import mongoose from 'mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../../config/env.js';
import { User } from './user.model.js';
import { Session } from './session.model.js';
import { passwordService } from './password.service.js';
import { createIdentityRuntime } from './runtime.js';

const dbName = `mp_auth_${randomUUID().slice(0, 12)}`;
const testUri = new URL(env.MONGODB_URI);
testUri.pathname = `/${dbName}`;
const config = {
  NODE_ENV: 'test',
  JWT_ACCESS_SECRET: 'integration-access-secret-with-at-least-32-bytes',
  CSRF_SECRET: 'integration-csrf-secret-with-at-least-32-bytes',
  JWT_ISSUER: 'marketpulse-api-test',
  JWT_AUDIENCE: 'marketpulse-web-test',
  MFA_ENCRYPTION_KEYRING: new Map([['test-key', Buffer.alloc(32, 9)]]),
  MFA_ENCRYPTION_ACTIVE_KEY_ID: 'test-key',
};
const logger = { info: vi.fn() };
let runtime;
let account;
let now;
let connected = false;

const credentialsFor = (loginResult) => loginResult.refreshToken;
const loginAccount = () =>
  runtime.auth.login({ email: account.email, password: 'Integration passphrase 2026' });

describe('Identity session persistence integration', () => {
  beforeAll(async () => {
    await mongoose.connect(testUri.toString(), { serverSelectionTimeoutMS: 3000 });
    connected = true;
    await Promise.all([User.init(), Session.init()]);
    account = await User.create({
      email: 'employee@example.test',
      passwordHash: await passwordService.hash('Integration passphrase 2026'),
      role: 'Sales Representative',
      status: 'active',
      mfa: { status: 'notEnabled' },
    });
    now = Date.UTC(2026, 0, 1);
    runtime = createIdentityRuntime({ config, logger, clock: () => now });
  });

  beforeEach(async () => {
    if (connected) await Session.deleteMany({});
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

  it('creates independent sessions and persists only refresh-token hashes', async () => {
    const first = await loginAccount();
    const second = await loginAccount();
    expect(first.refreshToken).not.toBe(second.refreshToken);
    expect(first.accessToken).not.toBe(second.accessToken);

    const rows = await Session.find({ userId: account._id }).select(
      '+currentTokenHash +tokenFamilyId',
    );
    expect(rows).toHaveLength(2);
    expect(
      rows.every(
        (row) =>
          row.currentTokenHash !== first.refreshToken &&
          row.currentTokenHash !== second.refreshToken,
      ),
    ).toBe(true);
    expect(rows.every((row) => /^[a-f\d]{64}$/u.test(row.currentTokenHash))).toBe(true);
    expect(JSON.stringify(rows[0])).not.toContain('currentTokenHash');
    expect(JSON.stringify(rows[0])).not.toContain('tokenFamilyId');
    expect(Session.schema.indexes().every(([, options]) => !options.expireAfterSeconds)).toBe(true);
  });

  it('atomically rotates refresh credentials and detects reuse by revoking that family', async () => {
    const initial = await loginAccount();
    const next = await runtime.auth.refresh(credentialsFor(initial));
    expect(next.refreshToken).not.toBe(initial.refreshToken);
    const row = await Session.findOne({ userId: account._id }).select(
      '+currentTokenHash +usedTokenHashes',
    );
    expect(row.currentTokenHash).not.toBe(initial.refreshToken);
    expect(row.usedTokenHashes).toContain(
      createHash('sha256').update(initial.refreshToken).digest('hex'),
    );
  });

  it('revokes a family on an old-token replay and rejects its rotated token', async () => {
    const initial = await loginAccount();
    const independentDevice = await loginAccount();
    const rotated = await runtime.auth.refresh(initial.refreshToken);
    await expect(runtime.auth.refresh(initial.refreshToken)).rejects.toMatchObject({
      name: 'SessionRefreshFailedError',
    });
    await expect(runtime.auth.refresh(rotated.refreshToken)).rejects.toMatchObject({
      name: 'SessionRefreshFailedError',
    });
    const oldTokenHash = createHash('sha256').update(initial.refreshToken).digest('hex');
    const row = await Session.findOne({ userId: account._id, usedTokenHashes: oldTokenHash });
    expect(row.revokedAt).toBeInstanceOf(Date);
    expect(row.revocationReason).toBe('refresh-reuse');
    await expect(runtime.auth.refresh(independentDevice.refreshToken)).resolves.toMatchObject({
      refreshToken: expect.any(String),
    });
  });

  it('does not allow two concurrent requests to rotate one credential successfully', async () => {
    const initial = await loginAccount();
    const outcomes = await Promise.allSettled([
      runtime.auth.refresh(initial.refreshToken),
      runtime.auth.refresh(initial.refreshToken),
    ]);
    expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const row = await Session.findOne({ userId: account._id });
    expect(row.revocationReason).toBe('refresh-reuse');
    expect(row.revokedAt).toBeInstanceOf(Date);
  });

  it('enforces idle and absolute expiry without extending the absolute timestamp', async () => {
    const initial = await loginAccount();
    const idleExpired = new Date(now + 8 * 24 * 60 * 60 * 1000);
    now = idleExpired.getTime();
    await expect(runtime.auth.refresh(initial.refreshToken)).rejects.toMatchObject({
      name: 'SessionRefreshFailedError',
    });

    await Session.deleteMany({});
    now = Date.UTC(2026, 0, 1);
    const absoluteStart = now;
    const login = await loginAccount();
    const absolute = new Date(absoluteStart + 30 * 24 * 60 * 60 * 1000);
    let currentRefreshToken = login.refreshToken;
    for (const day of [6, 12, 18, 24, 29]) {
      now = absoluteStart + day * 24 * 60 * 60 * 1000;
      const rotated = await runtime.auth.refresh(currentRefreshToken);
      currentRefreshToken = rotated.refreshToken;
    }
    const beforeExpiry = await Session.findOne({ userId: account._id });
    expect(beforeExpiry.absoluteExpiresAt).toEqual(absolute);
    now = absolute.getTime() + 1;
    await expect(runtime.auth.refresh(currentRefreshToken)).rejects.toMatchObject({
      name: 'SessionRefreshFailedError',
    });
  });

  it('makes logout idempotent and prevents further refresh while preserving other devices', async () => {
    const first = await loginAccount();
    const second = await loginAccount();
    await runtime.auth.logout(first.refreshToken);
    await runtime.auth.logout(first.refreshToken);
    await expect(runtime.auth.authenticateAccessToken(first.accessToken)).rejects.toMatchObject({
      name: 'AuthenticationFailedError',
    });
    await expect(runtime.auth.refresh(first.refreshToken)).rejects.toMatchObject({
      name: 'SessionRefreshFailedError',
    });
    await expect(runtime.auth.refresh(second.refreshToken)).resolves.toMatchObject({
      refreshToken: expect.any(String),
    });
  });

  it('writes security events without credentials, email, or raw tokens', async () => {
    const result = await loginAccount();
    await runtime.auth.refresh(result.refreshToken);
    const rendered = JSON.stringify(logger.info.mock.calls);
    expect(rendered).not.toContain(result.refreshToken);
    expect(rendered).not.toContain(result.accessToken);
    expect(rendered).not.toContain('Integration passphrase 2026');
    expect(rendered).not.toContain('employee@example.test');
    expect(rendered).toContain('login.succeeded');
    expect(rendered).toContain('refresh.succeeded');
  });
});
