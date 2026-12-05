import { ACCOUNT_STATUSES, USER_ROLES, validateEmail } from '../domain/roles.js';
import { validatePassword } from '../domain/passwordPolicy.js';
import {
  EmployeeEmailUnavailableError,
  IdentityAccessDeniedError,
  InvitationAlreadyPendingError,
  InvitationInvalidError,
  PasswordResetInvalidError,
  PasswordResetUnavailableError,
} from './employeeCredentialErrors.js';

const INVITATION_LIFETIME_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_LIFETIME_MS = 30 * 60 * 1000;
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/iu;

function asDate(clock) {
  return new Date(clock());
}

function publicUser(user) {
  return Object.freeze({
    id: String(user._id ?? user.id),
    email: user.email,
    role: user.role,
    status: user.status,
  });
}

export function createEmployeeCredentialsService({
  users,
  tokens,
  sessions,
  passwords,
  credentials,
  withTransaction,
  securityEvents,
  clock = () => Date.now(),
}) {
  if (
    !users ||
    !tokens ||
    !sessions ||
    !passwords ||
    !credentials ||
    !withTransaction ||
    !securityEvents
  ) {
    throw new TypeError('Employee credential dependencies are required.');
  }

  async function requireAdmin(actor, action) {
    if (actor?.role === 'Admin' && typeof actor.userId === 'string') return;
    await securityEvents.record({
      type: 'identity.admin_action_denied',
      action,
      actorId: actor?.userId,
    });
    throw new IdentityAccessDeniedError();
  }

  async function rejectInvitation(record, outcome = 'rejected') {
    await securityEvents.record({
      type: outcome === 'expired' ? 'invitation.expired' : 'invitation.rejected',
      userId: record?.userId,
      outcome,
    });
    throw new InvitationInvalidError();
  }

  async function rejectPasswordReset(record, outcome = 'rejected') {
    await securityEvents.record({
      type: outcome === 'expired' ? 'password_reset.expired' : 'password_reset.rejected',
      userId: record?.userId,
      outcome,
    });
    throw new PasswordResetInvalidError();
  }

  return Object.freeze({
    async inviteEmployee({ actor, email, role }) {
      await requireAdmin(actor, 'employee.invite');
      const normalizedEmail = validateEmail(email);
      if (!USER_ROLES.includes(role)) throw new TypeError('Select an approved employee role.');

      const now = asDate(clock);
      const expiresAt = new Date(now.getTime() + INVITATION_LIFETIME_MS);
      const oneTimeToken = credentials.createOneTimeToken();
      let employee;
      let replacedInvitation = false;

      try {
        employee = await withTransaction(async (session) => {
          let user = await users.findByNormalizedEmail(normalizedEmail, session);
          if (user && user.status !== ACCOUNT_STATUSES[0]) {
            throw new EmployeeEmailUnavailableError();
          }
          let previousInvitation;
          if (user) {
            if (user.role !== role) throw new EmployeeEmailUnavailableError();
            previousInvitation = await tokens.findLatestForUser(user._id, 'invitation', session);
            if (!previousInvitation || previousInvitation.state === 'consumed') {
              throw new EmployeeEmailUnavailableError();
            }
            if (previousInvitation.state === 'pending' && previousInvitation.expiresAt > now) {
              throw new InvitationAlreadyPendingError();
            }
          }
          if (!user) {
            user = await users.createInvitedEmployee(
              {
                email: normalizedEmail,
                normalizedEmail,
                passwordHash: await passwords.hash(credentials.createInitialPlaceholderPassword()),
                role,
                status: 'pendingActivation',
                mfa: { status: role === 'Admin' ? 'required' : 'notEnabled' },
              },
              session,
            );
          }

          const pending = await tokens.findPendingForUser(user._id, 'invitation', now, session);
          if (pending) throw new InvitationAlreadyPendingError();
          const revokedCount = await tokens.revokePendingForUser(
            user._id,
            'invitation',
            now,
            session,
          );
          replacedInvitation = Boolean(previousInvitation) || revokedCount > 0;
          await tokens.create(
            {
              tokenHash: oneTimeToken.hash,
              purpose: 'invitation',
              userId: user._id,
              createdBy: actor.userId,
              createdAt: now,
              expiresAt,
              state: 'pending',
              consumedAt: null,
              revokedAt: null,
            },
            session,
          );
          return user;
        });
      } catch (error) {
        if (
          error instanceof EmployeeEmailUnavailableError ||
          error instanceof InvitationAlreadyPendingError
        )
          throw error;
        if (error?.code === 11000) throw new EmployeeEmailUnavailableError();
        throw error;
      }

      if (replacedInvitation) {
        await securityEvents.record({
          type: 'invitation.replaced',
          actorId: actor.userId,
          userId: String(employee._id),
        });
      }
      await securityEvents.record({
        type: 'invitation.created',
        actorId: actor.userId,
        userId: String(employee._id),
      });
      return Object.freeze({
        user: publicUser(employee),
        invitationToken: oneTimeToken.token,
        expiresAt,
      });
    },

    async acceptInvitation({ token, password }) {
      validatePassword(password);
      const tokenHash = credentials.hashOneTimeToken(token);
      const record = tokenHash ? await tokens.findByHash(tokenHash) : null;
      const now = asDate(clock);
      if (
        !record ||
        record.purpose !== 'invitation' ||
        record.state !== 'pending' ||
        record.consumedAt ||
        record.revokedAt
      ) {
        return rejectInvitation(record);
      }
      if (record.expiresAt <= now) return rejectInvitation(record, 'expired');

      const passwordHash = await passwords.hash(password);
      try {
        await withTransaction(async (session) => {
          const consumed = await tokens.consume(tokenHash, 'invitation', now, session);
          if (!consumed) throw new InvitationInvalidError();
          const activated = await users.activatePendingEmployee(
            consumed.userId,
            passwordHash,
            session,
          );
          if (!activated) throw new InvitationInvalidError();
        });
      } catch (error) {
        if (error instanceof InvitationInvalidError) return rejectInvitation(record);
        throw error;
      }

      const user = await users.findById(record.userId);
      await securityEvents.record({ type: 'invitation.accepted', userId: record.userId });
      return Object.freeze({ user: publicUser(user) });
    },

    async initiatePasswordReset({ actor, userId }) {
      await requireAdmin(actor, 'password_reset.initiate');
      if (typeof userId !== 'string' || !OBJECT_ID_PATTERN.test(userId)) {
        await securityEvents.record({
          type: 'password_reset.rejected',
          actorId: actor.userId,
          outcome: 'unavailable',
        });
        throw new PasswordResetUnavailableError();
      }

      const now = asDate(clock);
      const expiresAt = new Date(now.getTime() + PASSWORD_RESET_LIFETIME_MS);
      const oneTimeToken = credentials.createOneTimeToken();
      let replacedCount;
      let target;
      try {
        target = await withTransaction(async (session) => {
          const user = await users.findById(userId, session);
          if (!user || user.status !== 'active') throw new PasswordResetUnavailableError();
          replacedCount = await tokens.revokePendingForUser(
            user._id,
            'passwordReset',
            now,
            session,
          );
          await tokens.create(
            {
              tokenHash: oneTimeToken.hash,
              purpose: 'passwordReset',
              userId: user._id,
              createdBy: actor.userId,
              createdAt: now,
              expiresAt,
              state: 'pending',
              consumedAt: null,
              revokedAt: null,
            },
            session,
          );
          return user;
        });
      } catch (error) {
        if (error instanceof PasswordResetUnavailableError) {
          await securityEvents.record({
            type: 'password_reset.rejected',
            actorId: actor.userId,
            userId,
            outcome: 'unavailable',
          });
          throw error;
        }
        if (error?.code === 11000) throw new PasswordResetUnavailableError();
        throw error;
      }

      if (replacedCount > 0) {
        await securityEvents.record({
          type: 'password_reset.replaced',
          actorId: actor.userId,
          userId: String(target._id),
        });
      }
      await securityEvents.record({
        type: 'password_reset.initiated',
        actorId: actor.userId,
        userId: String(target._id),
      });
      return Object.freeze({ resetToken: oneTimeToken.token, expiresAt });
    },

    async completePasswordReset({ token, password }) {
      validatePassword(password);
      const tokenHash = credentials.hashOneTimeToken(token);
      const record = tokenHash ? await tokens.findByHash(tokenHash) : null;
      const now = asDate(clock);
      if (
        !record ||
        record.purpose !== 'passwordReset' ||
        record.state !== 'pending' ||
        record.consumedAt ||
        record.revokedAt
      ) {
        return rejectPasswordReset(record);
      }
      if (record.expiresAt <= now) return rejectPasswordReset(record, 'expired');

      const passwordHash = await passwords.hash(password);
      let revokedCount;
      try {
        await withTransaction(async (session) => {
          const consumed = await tokens.consume(tokenHash, 'passwordReset', now, session);
          if (!consumed) throw new PasswordResetInvalidError();
          const updated = await users.updateActivePassword(consumed.userId, passwordHash, session);
          if (!updated) throw new PasswordResetInvalidError();
          revokedCount = await sessions.revokeAllForUser(consumed.userId, 'security', now, session);
        });
      } catch (error) {
        if (error instanceof PasswordResetInvalidError) return rejectPasswordReset(record);
        throw error;
      }

      await securityEvents.record({ type: 'password_reset.completed', userId: record.userId });
      await securityEvents.record({
        type: 'password_reset.sessions_revoked',
        userId: record.userId,
        count: revokedCount,
      });
      return Object.freeze({ completed: true });
    },
  });
}
