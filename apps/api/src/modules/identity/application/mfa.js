import {
  MfaChallengeFailedError,
  MfaOperationDeniedError,
  MfaRateLimitExceededError,
  MfaVerificationFailedError,
} from './mfaErrors.js';

function asDate(clock) {
  return new Date(clock());
}

function hasVerifiedMfa(user) {
  return Boolean(
    user?.mfa?.status === 'enrolled' &&
    user.mfa.verifiedAt &&
    user.mfa.secret?.ciphertext &&
    user.mfa.secret?.nonce &&
    user.mfa.secret?.authTag &&
    user.mfa.secret?.keyId,
  );
}

function canEnrollMfa(user) {
  if (!user || user.status !== 'active' || user.mfa?.verifiedAt || user.mfa?.secret) return false;
  return user.role === 'Admin'
    ? user.mfa?.status === 'required'
    : user.mfa?.status === 'notEnabled';
}

function provisioningInfo(totp, user, secret) {
  return Object.freeze({
    secret,
    provisioningUri: totp.createProvisioningUri({ secret, email: user.email }),
  });
}

export function createMfaService({
  users,
  challenges,
  challengeTokens,
  encryption,
  totp,
  recoveryCodes,
  passwords,
  rateLimiter,
  withTransaction,
  securityEvents,
  clock = () => Date.now(),
}) {
  if (
    !users ||
    !challenges ||
    !challengeTokens ||
    !encryption ||
    !totp ||
    !recoveryCodes ||
    !passwords ||
    !rateLimiter ||
    !withTransaction ||
    !securityEvents
  ) {
    throw new TypeError('MFA dependencies are required.');
  }

  async function reserveVerification(user, ip) {
    const ticket = rateLimiter.consume({ ip, identifier: user?.email ?? '' });
    if (!ticket.allowed) {
      await securityEvents.record({
        type: 'mfa.verification.rate_limited',
        userId: user?._id ? String(user._id) : undefined,
        dimension: ticket.dimension,
      });
      throw new MfaRateLimitExceededError(ticket.retryAfter);
    }
    return ticket;
  }

  async function finishVerification(ticket, user, eventType) {
    ticket.release();
    await securityEvents.record({ type: eventType, userId: String(user._id) });
  }

  async function failedVerification(error, ticket, user) {
    if (error instanceof MfaVerificationFailedError || error instanceof MfaChallengeFailedError) {
      await securityEvents.record({
        type:
          error instanceof MfaChallengeFailedError
            ? 'mfa.challenge.rejected'
            : 'mfa.verification.failed',
        userId: user?._id ? String(user._id) : undefined,
        outcome: error.reason === 'expired' ? 'expired' : 'rejected',
      });
      throw error;
    }
    ticket?.release();
    throw error;
  }

  async function prepareChallenge(token, expectedPurpose, ip, shouldRateLimit = false) {
    let identity;
    try {
      identity = await challengeTokens.verify(token);
    } catch (error) {
      if (shouldRateLimit) await reserveVerification(null, ip);
      await securityEvents.record({
        type: error?.reason === 'expired' ? 'mfa.challenge.expired' : 'mfa.challenge.rejected',
        outcome: error?.reason === 'expired' ? 'expired' : 'rejected',
      });
      throw new MfaChallengeFailedError();
    }
    const [record, user] = await Promise.all([
      challenges.findByHash(identity.challengeHash),
      users.findByIdForMfa(identity.userId),
    ]);
    const now = asDate(clock);
    const expired = Boolean(record && record.expiresAt <= now);
    if (
      !record ||
      record.purpose !== expectedPurpose ||
      record.userId !== identity.userId ||
      record.consumedAt ||
      record.revokedAt ||
      expired ||
      !user ||
      user.status !== 'active'
    ) {
      if (shouldRateLimit) await reserveVerification(user, ip);
      await securityEvents.record({
        type: expired ? 'mfa.challenge.expired' : 'mfa.challenge.rejected',
        userId: user?._id ? String(user._id) : undefined,
        outcome: expired ? 'expired' : 'rejected',
      });
      throw new MfaChallengeFailedError();
    }
    const ticket = shouldRateLimit ? await reserveVerification(user, ip) : null;
    return { identity, record, user, ticket, now };
  }

  function verifyProof(user, code, now) {
    if (!hasVerifiedMfa(user)) throw new MfaVerificationFailedError();
    const secret = encryption.decrypt(user.mfa.secret, String(user._id));
    const timeStep = totp.findMatchingTotpStep(
      secret,
      code,
      now.getTime(),
      user.mfa.lastTotpTimeStep ?? -1,
    );
    if (timeStep !== null) return { kind: 'totp', timeStep };
    const codeHash = recoveryCodes.hash(code);
    if (codeHash && user.mfa.recoveryCodeHashes?.includes(codeHash)) {
      return { kind: 'recovery', codeHash };
    }
    throw new MfaVerificationFailedError();
  }

  async function consumeProof(userId, proof, session) {
    const consumed =
      proof.kind === 'totp'
        ? await users.consumeTotpTimeStep({ userId, timeStep: proof.timeStep, session })
        : await users.consumeRecoveryCode({ userId, codeHash: proof.codeHash, session });
    if (!consumed) throw new MfaVerificationFailedError();
  }

  async function verifyPasswordProof(user, password, code, now, session) {
    if (!hasVerifiedMfa(user) || !(await passwords.verify(password, user.passwordHash))) {
      throw new MfaVerificationFailedError();
    }
    const proof = verifyProof(user, code, now);
    await consumeProof(user._id, proof, session);
    return proof;
  }

  async function generateStoredRecoveryCodes() {
    const codes = recoveryCodes.create();
    return { codes, hashes: codes.map((code) => recoveryCodes.hash(code)) };
  }

  return Object.freeze({
    async createLoginChallenge(user, purpose) {
      const challenge = await challengeTokens.issue({ userId: user._id, purpose });
      await securityEvents.record({
        type: 'mfa.challenge.issued',
        userId: String(user._id),
        outcome: purpose,
      });
      return Object.freeze({
        challengeToken: challenge.token,
        purpose,
        expiresAt: challenge.expiresAt,
      });
    },

    async beginAdminEnrollment({ challengeToken }) {
      const prepared = await prepareChallenge(challengeToken, 'adminEnrollment');
      const { user, identity, now } = prepared;
      if (user.role !== 'Admin' || !canEnrollMfa(user)) throw new MfaChallengeFailedError();
      const secret = totp.generateTotpSecret();
      const encryptedSecret = encryption.encrypt(secret, String(user._id));
      let enrollmentChallenge;
      try {
        await withTransaction(async (session) => {
          const consumed = await challenges.consume(
            identity.challengeHash,
            'adminEnrollment',
            now,
            session,
          );
          if (!consumed) throw new MfaChallengeFailedError();
          const pending = await users.storePendingMfaSecret(user._id, encryptedSecret, session);
          if (!pending) throw new MfaChallengeFailedError();
          await challenges.revokePendingForUser(user._id, 'adminEnrollmentVerify', now, session);
          enrollmentChallenge = await challengeTokens.issue({
            userId: user._id,
            purpose: 'adminEnrollmentVerify',
            session,
          });
        });
      } catch {
        await securityEvents.record({
          type: 'mfa.enrollment.rejected',
          userId: String(user._id),
          outcome: 'rejected',
        });
        throw new MfaChallengeFailedError();
      }
      await securityEvents.record({ type: 'mfa.enrollment.initiated', userId: String(user._id) });
      return Object.freeze({
        ...provisioningInfo(totp, user, secret),
        challengeToken: enrollmentChallenge.token,
        expiresAt: enrollmentChallenge.expiresAt,
      });
    },

    async verifyAdminEnrollment({ challengeToken, code, ip }) {
      const prepared = await prepareChallenge(challengeToken, 'adminEnrollmentVerify', ip, true);
      const { identity, user, ticket, now } = prepared;
      const generated = await generateStoredRecoveryCodes();
      try {
        let updatedUser;
        let matchedStep;
        await withTransaction(async (session) => {
          const freshUser = await users.findByIdForMfa(user._id, session);
          if (!freshUser || freshUser.role !== 'Admin' || !canEnrollMfa(freshUser)) {
            throw new MfaVerificationFailedError();
          }
          const pendingSecret = freshUser.mfa.pendingSecret;
          if (!pendingSecret?.ciphertext) throw new MfaVerificationFailedError();
          const decrypted = encryption.decrypt(pendingSecret, String(user._id));
          matchedStep = totp.findMatchingTotpStep(decrypted, code, now.getTime(), -1);
          if (matchedStep === null) throw new MfaVerificationFailedError();
          const consumedChallenge = await challenges.consume(
            identity.challengeHash,
            'adminEnrollmentVerify',
            now,
            session,
          );
          if (!consumedChallenge) throw new MfaChallengeFailedError();
          updatedUser = await users.completeMfaEnrollment({
            userId: user._id,
            pendingCiphertext: pendingSecret.ciphertext,
            encryptedSecret: pendingSecret,
            timeStep: matchedStep,
            recoveryCodeHashes: generated.hashes,
            now,
            session,
          });
          if (!updatedUser) throw new MfaVerificationFailedError();
        });
        await finishVerification(ticket, updatedUser, 'mfa.enrollment.completed');
        const authenticatedUser = await users.findByIdForAuthentication(updatedUser._id);
        return Object.freeze({ user: authenticatedUser, recoveryCodes: generated.codes });
      } catch (error) {
        return failedVerification(error, ticket, user);
      }
    },

    async verifyLoginChallenge({ challengeToken, code, ip }) {
      const prepared = await prepareChallenge(challengeToken, 'mfaLogin', ip, true);
      const { identity, user, ticket, now } = prepared;
      try {
        let verifiedUser;
        let proof;
        await withTransaction(async (session) => {
          const freshUser = await users.findByIdForMfa(user._id, session);
          if (!freshUser || !hasVerifiedMfa(freshUser)) throw new MfaVerificationFailedError();
          proof = verifyProof(freshUser, code, now);
          const consumedChallenge = await challenges.consume(
            identity.challengeHash,
            'mfaLogin',
            now,
            session,
          );
          if (!consumedChallenge) throw new MfaChallengeFailedError();
          await consumeProof(freshUser._id, proof, session);
          verifiedUser = freshUser;
        });
        await finishVerification(
          ticket,
          verifiedUser,
          proof.kind === 'recovery' ? 'mfa.recovery_code.consumed' : 'mfa.verification.succeeded',
        );
        return verifiedUser;
      } catch (error) {
        return failedVerification(error, ticket, user);
      }
    },

    async beginEmployeeEnrollment({ userId, password, ip }) {
      const user = await users.findByIdForMfa(userId);
      const ticket = await reserveVerification(user, ip);
      try {
        if (
          !user ||
          user.role === 'Admin' ||
          !canEnrollMfa(user) ||
          !(await passwords.verify(password, user.passwordHash))
        ) {
          await securityEvents.record({
            type: 'mfa.enrollment.rejected',
            userId: user?._id ? String(user._id) : undefined,
            outcome: 'rejected',
          });
          throw new MfaVerificationFailedError();
        }
        const secret = totp.generateTotpSecret();
        const encryptedSecret = encryption.encrypt(secret, String(user._id));
        const pending = await users.storePendingMfaSecret(user._id, encryptedSecret);
        if (!pending) throw new MfaOperationDeniedError();
        ticket.release();
        await securityEvents.record({ type: 'mfa.enrollment.initiated', userId: String(user._id) });
        return provisioningInfo(totp, user, secret);
      } catch (error) {
        if (
          error instanceof MfaVerificationFailedError ||
          error instanceof MfaOperationDeniedError
        ) {
          throw error;
        }
        ticket.release();
        throw error;
      }
    },

    async verifyEmployeeEnrollment({ userId, code, ip }) {
      const user = await users.findByIdForMfa(userId);
      const ticket = await reserveVerification(user, ip);
      const now = asDate(clock);
      const generated = await generateStoredRecoveryCodes();
      try {
        let updatedUser;
        await withTransaction(async (session) => {
          const freshUser = await users.findByIdForMfa(userId, session);
          if (!freshUser || freshUser.role === 'Admin' || !canEnrollMfa(freshUser)) {
            throw new MfaVerificationFailedError();
          }
          const pendingSecret = freshUser.mfa.pendingSecret;
          if (!pendingSecret?.ciphertext) throw new MfaVerificationFailedError();
          const secret = encryption.decrypt(pendingSecret, String(userId));
          const matchedStep = totp.findMatchingTotpStep(secret, code, now.getTime(), -1);
          if (matchedStep === null) throw new MfaVerificationFailedError();
          updatedUser = await users.completeMfaEnrollment({
            userId,
            pendingCiphertext: pendingSecret.ciphertext,
            encryptedSecret: pendingSecret,
            timeStep: matchedStep,
            recoveryCodeHashes: generated.hashes,
            now,
            session,
          });
          if (!updatedUser) throw new MfaVerificationFailedError();
        });
        await finishVerification(ticket, updatedUser, 'mfa.enrollment.completed');
        return Object.freeze({ recoveryCodes: generated.codes });
      } catch (error) {
        return failedVerification(error, ticket, user);
      }
    },

    async regenerateRecoveryCodes({ userId, password, code, ip }) {
      const user = await users.findByIdForMfa(userId);
      const ticket = await reserveVerification(user, ip);
      const now = asDate(clock);
      const generated = await generateStoredRecoveryCodes();
      try {
        let updatedUser;
        let proof;
        await withTransaction(async (session) => {
          const freshUser = await users.findByIdForMfa(userId, session);
          proof = await verifyPasswordProof(freshUser, password, code, now, session);
          const updated = await users.replaceRecoveryCodeHashes(userId, generated.hashes, session);
          if (!updated) throw new MfaVerificationFailedError();
          updatedUser = freshUser;
        });
        await finishVerification(
          ticket,
          updatedUser,
          proof.kind === 'recovery'
            ? 'mfa.recovery_codes.regenerated_with_recovery'
            : 'mfa.recovery_codes.regenerated',
        );
        return Object.freeze({ recoveryCodes: generated.codes });
      } catch (error) {
        return failedVerification(error, ticket, user);
      }
    },

    async disableEmployeeMfa({ userId, password, code, ip }) {
      const user = await users.findByIdForMfa(userId);
      const ticket = await reserveVerification(user, ip);
      const now = asDate(clock);
      try {
        let proof;
        await withTransaction(async (session) => {
          const freshUser = await users.findByIdForMfa(userId, session);
          if (!freshUser || freshUser.role === 'Admin') throw new MfaOperationDeniedError();
          proof = await verifyPasswordProof(freshUser, password, code, now, session);
          const disabled = await users.disableEmployeeMfa(userId, session);
          if (!disabled) throw new MfaOperationDeniedError();
        });
        await finishVerification(
          ticket,
          user,
          proof.kind === 'recovery'
            ? 'mfa.employee.disabled_with_recovery'
            : 'mfa.employee.disabled',
        );
        return Object.freeze({ disabled: true });
      } catch (error) {
        return failedVerification(error, ticket, user);
      }
    },
  });
}
