import { describe, expect, it, vi } from 'vitest';
import { createAuthenticationService } from './authentication.js';

function harness({
  user,
  users = {},
  mfa,
  rateLimiter: rateLimiterOverride,
  passwords: passwordOverrides = {},
  now = 1_700_000_000_000,
} = {}) {
  const session = {
    id: '65f000000000000000000002',
    userId: '65f000000000000000000001',
    tokenFamilyId: 'family-id',
  };
  const sessions = {
    create: vi.fn().mockResolvedValue(session),
    rotate: vi.fn().mockResolvedValue(session),
    revokeUsedTokenHash: vi.fn().mockResolvedValue(0),
    revokeSession: vi.fn().mockResolvedValue(1),
    revokeCurrentToken: vi.fn().mockResolvedValue(session),
    isActive: vi.fn().mockResolvedValue(true),
  };
  const passwords = { verify: vi.fn().mockResolvedValue(true), ...passwordOverrides };
  const credentials = {
    createTokenFamilyId: vi.fn().mockReturnValue('family-id'),
    createRefreshToken: vi
      .fn()
      .mockReturnValue({ token: 'opaque-refresh-token', hash: 'a'.repeat(64) }),
    hashRefreshToken: vi.fn((token) => (token === 'opaque-refresh-token' ? 'a'.repeat(64) : null)),
    createCsrfToken: vi.fn().mockReturnValue('signed-csrf-token'),
  };
  const accessTokens = {
    issue: vi.fn().mockResolvedValue('signed-access-token'),
    verify: vi.fn().mockResolvedValue({
      userId: '65f000000000000000000001',
      sessionId: session.id,
      role: user?.role ?? 'Sales Representative',
    }),
  };
  const securityEvents = { record: vi.fn().mockResolvedValue(undefined) };
  const rateLimiter = rateLimiterOverride ?? { clearIdentifier: vi.fn() };
  const account = {
    _id: '65f000000000000000000001',
    email: 'rep@example.com',
    role: 'Sales Representative',
    status: 'active',
    mfa: { status: 'notEnabled' },
    passwordHash: 'stored-bcrypt-hash',
    ...user,
  };
  if (user?.mfa) account.mfa = { status: 'notEnabled', ...user.mfa };
  const auth = createAuthenticationService({
    users: {
      findByEmailForAuthentication: vi.fn().mockResolvedValue(account),
      findByIdForAuthentication: vi.fn().mockResolvedValue(account),
      findById: vi.fn().mockResolvedValue(account),
      ...users,
    },
    sessions,
    passwords,
    credentials,
    accessTokens,
    mfa,
    rateLimiter,
    securityEvents,
    clock: () => now,
  });
  return {
    auth,
    account,
    sessions,
    passwords,
    credentials,
    accessTokens,
    rateLimiter,
    securityEvents,
  };
}

describe('Identity authentication application service', () => {
  it('authenticates active non-Admin accounts and persists only the refresh hash', async () => {
    const { auth, sessions, passwords, accessTokens, rateLimiter } = harness();
    const result = await auth.login({
      email: ' REP@Example.com ',
      password: 'A secure passphrase 2026',
    });
    expect(passwords.verify).toHaveBeenCalledWith('A secure passphrase 2026', 'stored-bcrypt-hash');
    expect(sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        currentTokenHash: 'a'.repeat(64),
        lastActivityAt: new Date(1_700_000_000_000),
        idleExpiresAt: new Date(1_700_000_000_000 + 7 * 24 * 60 * 60 * 1000),
        absoluteExpiresAt: new Date(1_700_000_000_000 + 30 * 24 * 60 * 60 * 1000),
      }),
    );
    expect(JSON.stringify(sessions.create.mock.calls[0][0])).not.toContain('opaque-refresh-token');
    expect(accessTokens.issue).toHaveBeenCalledWith({
      userId: '65f000000000000000000001',
      sessionId: '65f000000000000000000002',
      role: 'Sales Representative',
    });
    expect(result).toMatchObject({
      accessToken: 'signed-access-token',
      refreshToken: 'opaque-refresh-token',
      user: { email: 'rep@example.com', role: 'Sales Representative' },
    });
    expect(rateLimiter.clearIdentifier).toHaveBeenCalledWith('rep@example.com');
  });

  it('clears the email failure counter only after MFA verification produces a normal session', async () => {
    const rateLimiter = { clearIdentifier: vi.fn() };
    const admin = {
      _id: '65f000000000000000000001',
      email: 'rep@example.com',
      role: 'Admin',
      status: 'active',
      mfa: {
        status: 'enrolled',
        verifiedAt: new Date(1_700_000_000_000),
        secret: { ciphertext: 'ciphertext', nonce: 'nonce', authTag: 'tag', keyId: 'key' },
      },
    };
    const mfa = {
      verifyLoginChallenge: vi.fn().mockImplementation(async () => {
        expect(rateLimiter.clearIdentifier).not.toHaveBeenCalled();
        return admin;
      }),
    };
    const { auth, sessions } = harness({ user: admin, mfa, rateLimiter });
    sessions.create.mockImplementationOnce(async () => {
      expect(rateLimiter.clearIdentifier).not.toHaveBeenCalled();
      return {
        id: '65f000000000000000000002',
        userId: '65f000000000000000000001',
      };
    });

    await auth.completeMfaLogin({
      challengeToken: 'challenge',
      code: '123456',
      ip: '192.0.2.1',
    });
    expect(rateLimiter.clearIdentifier).toHaveBeenCalledOnce();
    expect(rateLimiter.clearIdentifier).toHaveBeenCalledWith('rep@example.com');
  });

  it.each([
    [
      'unknown account',
      { users: { findByEmailForAuthentication: vi.fn().mockResolvedValue(null) } },
    ],
    ['pending account', { user: { status: 'pendingActivation' } }],
    ['deactivated account', { user: { status: 'deactivated' } }],
    ['Admin requiring MFA', { user: { role: 'Admin', mfa: { status: 'required' } } }],
    [
      'Admin marked enrolled before MFA verification exists',
      { user: { role: 'Admin', mfa: { status: 'enrolled' } } },
    ],
  ])('uses the same failure for %s', async (_case, overrides) => {
    const { auth, sessions, passwords, securityEvents } = harness(overrides);
    await expect(
      auth.login({ email: 'rep@example.com', password: 'A secure passphrase 2026' }),
    ).rejects.toMatchObject({ name: 'AuthenticationFailedError' });
    expect(passwords.verify).toHaveBeenCalledOnce();
    expect(sessions.create).not.toHaveBeenCalled();
    expect(securityEvents.record).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'login.failed' }),
    );
  });

  it('returns the same generic failure for wrong passwords', async () => {
    const { auth, sessions } = harness({ passwords: { verify: vi.fn().mockResolvedValue(false) } });
    await expect(
      auth.login({ email: 'rep@example.com', password: 'wrong passphrase 2026' }),
    ).rejects.toMatchObject({ name: 'AuthenticationFailedError' });
    expect(sessions.create).not.toHaveBeenCalled();
  });

  it('revokes on recognized refresh-token reuse and rejects that token family', async () => {
    const { auth, sessions, securityEvents } = harness();
    sessions.rotate.mockResolvedValueOnce(null);
    sessions.revokeUsedTokenHash.mockResolvedValueOnce(1);
    await expect(auth.refresh('opaque-refresh-token')).rejects.toMatchObject({
      name: 'SessionRefreshFailedError',
    });
    expect(sessions.revokeUsedTokenHash).toHaveBeenCalledWith('a'.repeat(64), expect.any(Date));
    expect(securityEvents.record).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'refresh.reuse_detected' }),
    );
  });

  it('validates session state on access-token authentication', async () => {
    const { auth, sessions } = harness();
    await expect(auth.authenticateAccessToken('signed-access-token')).resolves.toMatchObject({
      userId: '65f000000000000000000001',
      sessionId: '65f000000000000000000002',
    });
    sessions.isActive.mockResolvedValueOnce(false);
    await expect(auth.authenticateAccessToken('signed-access-token')).rejects.toMatchObject({
      name: 'AuthenticationFailedError',
    });
  });

  it('returns only normalized authoritative identity fields without changing session state', async () => {
    const currentUser = {
      _id: '65f000000000000000000001',
      email: ' Current.User@Example.com ',
      role: 'Sales Manager',
      status: 'active',
      passwordHash: 'must-not-be-returned',
      mfa: {
        status: 'enrolled',
        verifiedAt: new Date(1_700_000_000_000),
        secret: {
          ciphertext: 'synthetic-ciphertext',
          nonce: 'synthetic-nonce',
          authTag: 'synthetic-tag',
          keyId: 'synthetic-key-id',
        },
        recoveryCodeHashes: ['must-not-be-returned'],
      },
    };
    const { auth, sessions } = harness({
      user: currentUser,
      users: { findByIdForAuthentication: vi.fn().mockResolvedValue(currentUser) },
    });

    await expect(
      auth.getCurrentUser({
        userId: currentUser._id,
        sessionId: '65f000000000000000000002',
        role: currentUser.role,
      }),
    ).resolves.toEqual({
      id: currentUser._id,
      email: 'current.user@example.com',
      role: 'Sales Manager',
    });
    expect(sessions.create).not.toHaveBeenCalled();
    expect(sessions.rotate).not.toHaveBeenCalled();
    expect(sessions.revokeSession).not.toHaveBeenCalled();
    expect(sessions.revokeCurrentToken).not.toHaveBeenCalled();
  });

  it.each([
    ['deactivated account', { status: 'deactivated' }],
    ['changed role', { role: 'Marketing Manager' }],
    ['Admin without verified MFA', { role: 'Admin', mfa: { status: 'required' } }],
  ])('rejects a current identity for a %s', async (_description, user) => {
    const { auth } = harness({ user });
    await expect(
      auth.getCurrentUser({
        userId: '65f000000000000000000001',
        sessionId: '65f000000000000000000002',
        role: 'Sales Representative',
      }),
    ).rejects.toMatchObject({ name: 'AuthenticationFailedError' });
  });
});
