import express from 'express';
import mongoose from 'mongoose';
import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../../config/env.js';
import { registerErrorHandlers, registerMiddleware } from '../../../app/registerMiddleware.js';
import { createAuthRouter } from '../../../transport/routes/auth.routes.js';
import { createMfaRouter } from '../../../transport/routes/mfa.routes.js';
import { User } from './user.model.js';
import { Session } from './session.model.js';
import { MfaChallenge } from './mfaChallenge.model.js';
import { passwordService } from './password.service.js';
import { decodeBase32, generateTotpSecret } from './totp.service.js';
import { createIdentityRuntime } from './runtime.js';
import { createMfaSecretEncryptionService } from './mfaSecretEncryption.service.js';

const dbName = `mp_mfa_${randomUUID().slice(0, 12)}`;
const testUri = new URL(env.MONGODB_URI);
testUri.pathname = `/${dbName}`;
const config = {
  NODE_ENV: 'test',
  JWT_ACCESS_SECRET: 'mfa-integration-access-secret-minimum-32',
  CSRF_SECRET: 'mfa-integration-csrf-secret-minimum-32-bytes',
  JWT_ISSUER: 'marketpulse-mfa-test',
  JWT_AUDIENCE: 'marketpulse-web-mfa-test',
  MFA_ENCRYPTION_KEYRING: new Map([
    ['mfa-old', Buffer.alloc(32, 11)],
    ['mfa-current', Buffer.alloc(32, 12)],
  ]),
  MFA_ENCRYPTION_ACTIVE_KEY_ID: 'mfa-current',
  LOGIN_MAX_FAILURES_PER_EMAIL: 15,
  LOGIN_MAX_FAILURES_PER_IP: 30,
};
const logger = { info: vi.fn() };
const adminPassword = 'Temporary Admin MFA passphrase';
const employeePassword = 'Employee MFA passphrase 2026';
let runtime;
let admin;
let employee;
let employeePasswordHash;
let now;
let connected = false;
const testEncryption = createMfaSecretEncryptionService({
  keyring: config.MFA_ENCRYPTION_KEYRING,
  activeKeyId: config.MFA_ENCRYPTION_ACTIVE_KEY_ID,
});

function currentTotp(secret, at = now) {
  const step = Math.floor(at / 30_000);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, '0');
}

async function createAdminLoginChallenge() {
  const result = await runtime.auth.login({ email: admin.email, password: adminPassword });
  expect(result).toMatchObject({ mfaRequired: true, purpose: 'adminEnrollment' });
  return result;
}

async function enrollAdmin() {
  const login = await createAdminLoginChallenge();
  const enrollment = await runtime.mfa.beginAdminEnrollment({
    challengeToken: login.challengeToken,
  });
  const session = await runtime.auth.completeAdminMfaEnrollment({
    challengeToken: enrollment.challengeToken,
    code: currentTotp(enrollment.secret),
    ip: '192.0.2.100',
  });
  return { login, enrollment, session };
}

function createMfaHttpApp() {
  const app = express();
  app.set('trust proxy', true);
  registerMiddleware(app, { config });
  app.use('/api/v1/auth', createAuthRouter({ authRuntime: runtime, config }));
  app.use('/api/v1/auth', createMfaRouter({ authRuntime: runtime, config }));
  registerErrorHandlers(app, { appLogger: { error: vi.fn() } });
  return app;
}

async function createEnrolledEmployee(email) {
  const user = await User.create({
    email,
    passwordHash: employeePasswordHash,
    role: 'Sales Representative',
    status: 'active',
    mfa: { status: 'notEnabled' },
  });
  const secret = generateTotpSecret();
  const encryptedSecret = testEncryption.encrypt(secret, String(user._id));
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        'mfa.status': 'enrolled',
        'mfa.secret': encryptedSecret,
        'mfa.verifiedAt': new Date(now),
        'mfa.lastTotpTimeStep': Math.floor(now / 30_000) - 1,
        'mfa.recoveryCodeHashes': [],
      },
    },
  );
  return { user, secret };
}

async function requestMfaLogin(app, email, ip, password = employeePassword) {
  return request(app)
    .post('/api/v1/auth/login')
    .set('X-Forwarded-For', ip)
    .send({ email, password });
}

async function verifyMfa(app, challengeToken, code, ip) {
  return request(app)
    .post('/api/v1/auth/mfa/verify')
    .set('X-Forwarded-For', ip)
    .send({ challengeToken, code });
}

describe('Identity MFA persistence and authentication integration', () => {
  beforeAll(async () => {
    await mongoose.connect(testUri.toString(), { serverSelectionTimeoutMS: 3000 });
    connected = true;
    await Promise.all([User.init(), Session.init(), MfaChallenge.init()]);
    now = Date.UTC(2026, 0, 1, 12);
    runtime = createIdentityRuntime({ config, logger, clock: () => now });
    employeePasswordHash = await passwordService.hash(employeePassword);
    admin = await User.create({
      email: 'admin@example.test',
      passwordHash: await passwordService.hash(adminPassword),
      role: 'Admin',
      status: 'active',
      mfa: { status: 'required' },
    });
  });

  beforeEach(async () => {
    if (!connected) return;
    await Promise.all([
      Session.deleteMany({}),
      MfaChallenge.deleteMany({}),
      User.deleteMany({ role: { $ne: 'Admin' } }),
      User.updateOne(
        { _id: admin._id },
        {
          $set: { 'mfa.status': 'required', 'mfa.verifiedAt': null },
          $unset: {
            'mfa.secret': 1,
            'mfa.pendingSecret': 1,
            'mfa.lastTotpTimeStep': 1,
            'mfa.recoveryCodeHashes': 1,
          },
        },
      ),
    ]);
    employee = undefined;
    logger.info.mockClear();
  });

  afterAll(async () => {
    if (!connected) return;
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  it('keeps the first Admin restricted until verified enrollment, then issues a normal session', async () => {
    const login = await createAdminLoginChallenge();
    expect(await Session.countDocuments({ userId: admin._id })).toBe(0);
    await expect(runtime.auth.authenticateAccessToken(login.challengeToken)).rejects.toMatchObject({
      name: 'InvalidAccessTokenError',
    });

    const enrollment = await runtime.mfa.beginAdminEnrollment({
      challengeToken: login.challengeToken,
    });
    expect(enrollment.provisioningUri).toContain('otpauth://totp/');
    expect(enrollment.provisioningUri).toContain(encodeURIComponent(admin.email));
    const pending = await User.findById(admin._id).select('+mfa.pendingSecret');
    expect(pending.mfa.status).toBe('required');
    expect(pending.mfa.pendingSecret.ciphertext).not.toBe(enrollment.secret);
    expect(JSON.stringify(pending)).not.toContain(enrollment.secret);
    expect(await Session.countDocuments({ userId: admin._id })).toBe(0);

    const verified = await runtime.auth.completeAdminMfaEnrollment({
      challengeToken: enrollment.challengeToken,
      code: currentTotp(enrollment.secret),
      ip: '192.0.2.100',
    });
    expect(verified.user).toMatchObject({ role: 'Admin' });
    expect(verified.recoveryCodes).toHaveLength(10);
    expect(await Session.countDocuments({ userId: admin._id, revokedAt: null })).toBe(1);
    await expect(runtime.auth.authenticateAccessToken(verified.accessToken)).resolves.toMatchObject(
      {
        userId: String(admin._id),
        role: 'Admin',
      },
    );
    const persisted = await User.findById(admin._id).select(
      '+mfa.secret +mfa.verifiedAt +mfa.recoveryCodeHashes',
    );
    expect(persisted.mfa.status).toBe('enrolled');
    expect(persisted.mfa.secret.keyId).toBe('mfa-current');
    expect(persisted.mfa.secret.ciphertext).not.toBe(enrollment.secret);
    expect(persisted.mfa.recoveryCodeHashes).toHaveLength(10);
    expect(persisted.toJSON().mfa).not.toHaveProperty('secret');
    expect(persisted.toJSON().mfa).not.toHaveProperty('recoveryCodeHashes');
  });

  it('requires second factor on subsequent Admin login and prevents TOTP replay', async () => {
    const { enrollment } = await enrollAdmin();
    const challenge = await runtime.auth.login({ email: admin.email, password: adminPassword });
    expect(challenge).toMatchObject({ mfaRequired: true, purpose: 'mfaLogin' });
    expect(await Session.countDocuments({ userId: admin._id, revokedAt: null })).toBe(1);
    await expect(
      runtime.auth.completeMfaLogin({
        challengeToken: challenge.challengeToken,
        code: 'not-a-code',
        ip: '192.0.2.100',
      }),
    ).rejects.toMatchObject({ name: 'MfaVerificationFailedError' });
    now += 30_000;
    const acceptedCode = currentTotp(enrollment.secret);
    const accepted = await runtime.auth.completeMfaLogin({
      challengeToken: challenge.challengeToken,
      code: acceptedCode,
      ip: '192.0.2.100',
    });
    expect(accepted.user.role).toBe('Admin');
    const replayChallenge = await runtime.auth.login({
      email: admin.email,
      password: adminPassword,
    });
    await expect(
      runtime.auth.completeMfaLogin({
        challengeToken: replayChallenge.challengeToken,
        code: acceptedCode,
        ip: '192.0.2.100',
      }),
    ).rejects.toMatchObject({ name: 'MfaVerificationFailedError' });
  });

  it('allows only one concurrent TOTP verification and persists the accepted user time-step', async () => {
    const { enrollment } = await enrollAdmin();
    now += 30_000;
    const acceptedStep = Math.floor(now / 30_000);
    const first = await runtime.auth.login({ email: admin.email, password: adminPassword });
    const second = await runtime.auth.login({ email: admin.email, password: adminPassword });
    const code = currentTotp(enrollment.secret);

    const attempts = await Promise.allSettled([
      runtime.auth.completeMfaLogin({
        challengeToken: first.challengeToken,
        code,
        ip: '192.0.2.111',
      }),
      runtime.auth.completeMfaLogin({
        challengeToken: second.challengeToken,
        code,
        ip: '192.0.2.112',
      }),
    ]);
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(1);
    const persisted = await User.findById(admin._id).select('+mfa.lastTotpTimeStep');
    expect(persisted.mfa.lastTotpTimeStep).toBe(acceptedStep);
  });

  it('rejects a consumed MFA challenge even when retried with a fresh valid TOTP step', async () => {
    const { enrollment } = await enrollAdmin();
    const challenge = await runtime.auth.login({ email: admin.email, password: adminPassword });
    now += 30_000;
    await runtime.auth.completeMfaLogin({
      challengeToken: challenge.challengeToken,
      code: currentTotp(enrollment.secret),
      ip: '192.0.2.113',
    });
    const sessionCount = await Session.countDocuments({ userId: admin._id, revokedAt: null });

    now += 30_000;
    await expect(
      runtime.auth.completeMfaLogin({
        challengeToken: challenge.challengeToken,
        code: currentTotp(enrollment.secret),
        ip: '192.0.2.113',
      }),
    ).rejects.toMatchObject({ name: 'MfaChallengeFailedError' });
    expect(await Session.countDocuments({ userId: admin._id, revokedAt: null })).toBe(sessionCount);
  });

  it('enables employee MFA only after TOTP verification and then requires a challenge at login', async () => {
    employee = await User.create({
      email: 'employee@example.test',
      passwordHash: await passwordService.hash(employeePassword),
      role: 'Sales Representative',
      status: 'active',
      mfa: { status: 'notEnabled' },
    });
    const passwordOnly = await runtime.auth.login({
      email: employee.email,
      password: employeePassword,
    });
    expect(passwordOnly).not.toHaveProperty('mfaRequired');
    expect(await Session.countDocuments({ userId: employee._id, revokedAt: null })).toBe(1);

    const enrollment = await runtime.mfa.beginEmployeeEnrollment({
      userId: String(employee._id),
      password: employeePassword,
      ip: '198.51.100.10',
    });
    let record = await User.findById(employee._id).select('+mfa.pendingSecret');
    expect(record.mfa.status).toBe('notEnabled');
    expect(record.mfa.pendingSecret.ciphertext).not.toBe(enrollment.secret);
    const completed = await runtime.mfa.verifyEmployeeEnrollment({
      userId: String(employee._id),
      code: currentTotp(enrollment.secret),
      ip: '198.51.100.10',
    });
    expect(completed.recoveryCodes).toHaveLength(10);
    record = await User.findById(employee._id).select('+mfa.secret +mfa.verifiedAt');
    expect(record.mfa.status).toBe('enrolled');
    expect(record.mfa.verifiedAt).toBeInstanceOf(Date);
    expect(record.mfa.secret.keyId).toBe('mfa-current');

    const challenged = await runtime.auth.login({
      email: employee.email,
      password: employeePassword,
    });
    expect(challenged).toMatchObject({ mfaRequired: true, purpose: 'mfaLogin' });
    expect(await Session.countDocuments({ userId: employee._id, revokedAt: null })).toBe(1);
    now += 30_000;
    const authenticated = await runtime.auth.completeMfaLogin({
      challengeToken: challenged.challengeToken,
      code: currentTotp(enrollment.secret),
      ip: '198.51.100.10',
    });
    expect(authenticated.user.role).toBe('Sales Representative');
    expect(await Session.countDocuments({ userId: employee._id, revokedAt: null })).toBe(2);
  });

  it('consumes recovery codes once and permits concurrent use only once', async () => {
    const { session } = await enrollAdmin();
    const code = session.recoveryCodes[0];
    const first = await runtime.auth.login({ email: admin.email, password: adminPassword });
    const second = await runtime.auth.login({ email: admin.email, password: adminPassword });
    const attempts = await Promise.allSettled([
      runtime.auth.completeMfaLogin({
        challengeToken: first.challengeToken,
        code,
        ip: '192.0.2.101',
      }),
      runtime.auth.completeMfaLogin({
        challengeToken: second.challengeToken,
        code,
        ip: '192.0.2.102',
      }),
    ]);
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(1);
    const stored = await User.findById(admin._id).select('+mfa.recoveryCodeHashes');
    expect(stored.mfa.recoveryCodeHashes).toHaveLength(9);
  });

  it('rejects expired challenges and never logs secrets, codes, or recovery codes', async () => {
    const { enrollment, session } = await enrollAdmin();
    const challenge = await runtime.auth.login({ email: admin.email, password: adminPassword });
    now += 5 * 60 * 1000;
    await expect(
      runtime.auth.completeMfaLogin({
        challengeToken: challenge.challengeToken,
        code: currentTotp(enrollment.secret),
        ip: '192.0.2.103',
      }),
    ).rejects.toMatchObject({ name: 'MfaChallengeFailedError' });
    const logged = JSON.stringify(logger.info.mock.calls);
    expect(logged).not.toContain(enrollment.secret);
    expect(logged).not.toContain(session.recoveryCodes[0]);
    expect(logged).not.toContain(currentTotp(enrollment.secret));
    expect(logged).not.toContain(challenge.challengeToken);
  });

  it('counts MFA failures across new challenges, enforces 15 email failures, and expires the window', async () => {
    const { enrollment } = await enrollAdmin();
    const app = createMfaHttpApp();

    for (let attempt = 0; attempt < 14; attempt += 1) {
      const ip = `198.51.100.${attempt + 1}`;
      const login = await requestMfaLogin(
        app,
        attempt % 2 ? 'ADMIN@example.test' : ' admin@example.test ',
        ip,
        adminPassword,
      );
      expect(login.status).toBe(200);
      expect(login.body.data.mfaRequired).toBe(true);
      const verification = await verifyMfa(
        app,
        login.body.data.challengeToken,
        attempt % 2 ? 'not-a-totp-code' : 'A'.repeat(22),
        ip,
      );
      expect(verification.status).toBe(401);
    }

    const fifteenthLogin = await requestMfaLogin(app, admin.email, '198.51.100.15', adminPassword);
    expect(fifteenthLogin.status).toBe(200);
    expect(
      (
        await verifyMfa(
          app,
          fifteenthLogin.body.data.challengeToken,
          'not-a-totp-code',
          '198.51.100.15',
        )
      ).status,
    ).toBe(401);

    const blocked = await requestMfaLogin(app, admin.email, '198.51.100.16', adminPassword);
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBe('900');

    now += 15 * 60 * 1000;
    const afterWindow = await requestMfaLogin(app, admin.email, '198.51.100.17', adminPassword);
    expect(afterWindow.status).toBe(200);
    const authenticated = await verifyMfa(
      app,
      afterWindow.body.data.challengeToken,
      currentTotp(enrollment.secret),
      '198.51.100.17',
    );
    expect(authenticated.status).toBe(200);
    expect(authenticated.headers['set-cookie']).toHaveLength(2);
  }, 30_000);

  it('clears the email failure counter only after successful MFA authentication', async () => {
    const { enrollment } = await enrollAdmin();
    const app = createMfaHttpApp();
    for (let attempt = 0; attempt < 13; attempt += 1) {
      const ip = `203.0.113.${attempt + 1}`;
      const login = await requestMfaLogin(app, admin.email, ip, adminPassword);
      expect(login.status).toBe(200);
      expect(
        (await verifyMfa(app, login.body.data.challengeToken, 'not-a-totp-code', ip)).status,
      ).toBe(401);
    }

    now += 30_000;
    const successfulLogin = await requestMfaLogin(app, admin.email, '203.0.113.20', adminPassword);
    expect(successfulLogin.status).toBe(200);
    const success = await verifyMfa(
      app,
      successfulLogin.body.data.challengeToken,
      currentTotp(enrollment.secret),
      '203.0.113.20',
    );
    expect(success.status).toBe(200);

    for (let attempt = 0; attempt < 15; attempt += 1) {
      const ip = `203.0.114.${attempt + 1}`;
      const login = await requestMfaLogin(app, admin.email, ip, adminPassword);
      expect(login.status).toBe(200);
      expect(
        (await verifyMfa(app, login.body.data.challengeToken, 'not-a-totp-code', ip)).status,
      ).toBe(401);
    }
    expect((await requestMfaLogin(app, admin.email, '203.0.114.20', adminPassword)).status).toBe(
      429,
    );
  }, 30_000);

  it('enforces 30 MFA failures per shared IP independently and expires that IP window', async () => {
    const app = createMfaHttpApp();
    const commonIp = '198.51.100.200';
    const users = [];
    for (let index = 0; index < 30; index += 1) {
      users.push(await createEnrolledEmployee(`mfa-ip-${index}@example.test`));
    }

    for (let index = 0; index < users.length; index += 1) {
      const login = await requestMfaLogin(app, users[index].user.email, commonIp);
      expect(login.status).toBe(200);
      const code = index % 2 ? 'not-a-totp-code' : 'A'.repeat(22);
      expect((await verifyMfa(app, login.body.data.challengeToken, code, commonIp)).status).toBe(
        401,
      );
    }

    const successfulLogin = await requestMfaLogin(app, users[0].user.email, '192.0.2.200');
    expect(successfulLogin.status).toBe(200);
    const successfulMfa = await verifyMfa(
      app,
      successfulLogin.body.data.challengeToken,
      currentTotp(users[0].secret),
      '192.0.2.200',
    );
    expect(successfulMfa.status).toBe(200);

    const challenge = await requestMfaLogin(app, users[1].user.email, '192.0.2.201');
    expect(challenge.status).toBe(200);
    const ipBlocked = await verifyMfa(
      app,
      challenge.body.data.challengeToken,
      'not-a-totp-code',
      commonIp,
    );
    expect(ipBlocked.status).toBe(429);
    expect(ipBlocked.headers['retry-after']).toBe('900');

    now += 15 * 60 * 1000;
    const afterWindow = await requestMfaLogin(app, users[1].user.email, commonIp);
    expect(afterWindow.status).toBe(200);
    const authenticated = await verifyMfa(
      app,
      afterWindow.body.data.challengeToken,
      currentTotp(users[1].secret),
      commonIp,
    );
    expect(authenticated.status).toBe(200);
    expect(authenticated.headers['set-cookie']).toHaveLength(2);
  }, 30_000);

  it('requires fresh password and MFA proof to regenerate recovery codes or disable employee MFA', async () => {
    employee = await User.create({
      email: 'optional@example.test',
      passwordHash: await passwordService.hash(employeePassword),
      role: 'Marketing Manager',
      status: 'active',
      mfa: { status: 'notEnabled' },
    });
    const enrollment = await runtime.mfa.beginEmployeeEnrollment({
      userId: String(employee._id),
      password: employeePassword,
      ip: '203.0.113.8',
    });
    const enrollmentCodes = await runtime.mfa.verifyEmployeeEnrollment({
      userId: String(employee._id),
      code: currentTotp(enrollment.secret),
      ip: '203.0.113.8',
    });
    const bearerSession = await runtime.auth.login({
      email: employee.email,
      password: employeePassword,
    });
    expect(bearerSession).toMatchObject({ mfaRequired: true });
    now += 30_000;
    const recoveryCodes = await runtime.mfa.regenerateRecoveryCodes({
      userId: String(employee._id),
      password: employeePassword,
      code: currentTotp(enrollment.secret),
      ip: '203.0.113.8',
    });
    expect(recoveryCodes.recoveryCodes).toHaveLength(10);
    for (const oldCode of enrollmentCodes.recoveryCodes) {
      const challenge = await runtime.auth.login({
        email: employee.email,
        password: employeePassword,
      });
      await expect(
        runtime.auth.completeMfaLogin({
          challengeToken: challenge.challengeToken,
          code: oldCode,
          ip: '203.0.113.40',
        }),
      ).rejects.toMatchObject({ name: 'MfaVerificationFailedError' });
    }

    const newCodeChallenges = await Promise.all([
      runtime.auth.login({ email: employee.email, password: employeePassword }),
      runtime.auth.login({ email: employee.email, password: employeePassword }),
    ]);
    const newCodeAttempts = await Promise.allSettled(
      newCodeChallenges.map((challenge) =>
        runtime.auth.completeMfaLogin({
          challengeToken: challenge.challengeToken,
          code: recoveryCodes.recoveryCodes[0],
          ip: '203.0.113.41',
        }),
      ),
    );
    expect(newCodeAttempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    expect(newCodeAttempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(1);

    now += 30_000;
    await expect(
      runtime.mfa.disableEmployeeMfa({
        userId: String(employee._id),
        password: employeePassword,
        code: currentTotp(enrollment.secret),
        ip: '203.0.113.8',
      }),
    ).resolves.toEqual({ disabled: true });
    const disabled = await User.findById(employee._id).select(
      '+mfa.secret +mfa.recoveryCodeHashes',
    );
    expect(disabled.mfa.status).toBe('notEnabled');
    expect(disabled.mfa.secret).toBeUndefined();
    expect(disabled.mfa.recoveryCodeHashes).toBeUndefined();
  }, 20_000);

  it('does not allow Admin MFA disable or accept a forged enrollment flag without secret material', async () => {
    await enrollAdmin();
    await expect(
      runtime.mfa.disableEmployeeMfa({
        userId: String(admin._id),
        password: adminPassword,
        code: '000000',
        ip: '192.0.2.105',
      }),
    ).rejects.toMatchObject({ name: 'MfaOperationDeniedError' });

    await User.updateOne(
      { _id: admin._id },
      { $set: { 'mfa.status': 'enrolled' }, $unset: { 'mfa.secret': 1, 'mfa.verifiedAt': 1 } },
    );
    await expect(
      runtime.auth.login({ email: admin.email, password: adminPassword }),
    ).rejects.toMatchObject({ name: 'AuthenticationFailedError' });
  });
});
