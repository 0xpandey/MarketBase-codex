import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmployeeCredentialsService } from './employeeCredentials.js';
import {
  EmployeeEmailUnavailableError,
  IdentityAccessDeniedError,
  InvitationAlreadyPendingError,
  InvitationInvalidError,
  PasswordResetInvalidError,
  PasswordResetUnavailableError,
} from './employeeCredentialErrors.js';

const admin = { userId: '65f000000000000000000010', role: 'Admin' };
const employeeId = '65f000000000000000000001';
const existingUser = (overrides = {}) => ({
  _id: employeeId,
  email: 'rep@example.com',
  normalizedEmail: 'rep@example.com',
  role: 'Sales Representative',
  status: 'active',
  mfa: { status: 'notEnabled' },
  ...overrides,
});

function setup({ initialUsers = [], now = 1_700_000_000_000 } = {}) {
  const usersById = new Map(initialUsers.map((user) => [String(user._id), { ...user }]));
  const usersByEmail = new Map(initialUsers.map((user) => [user.normalizedEmail, { ...user }]));
  const records = [];
  let nextId = 1;
  let nextToken = 1;
  const events = { record: vi.fn().mockResolvedValue(undefined) };
  const passwords = {
    hash: vi.fn(async (password) => `bcrypt:${password}`),
  };
  const credentials = {
    createOneTimeToken: vi.fn(() => {
      const token = `one-time-token-${String(nextToken++).padStart(2, '0')}`;
      return { token, hash: `hash:${token}` };
    }),
    hashOneTimeToken: vi.fn((token) =>
      typeof token === 'string' && token.startsWith('one-time-token-') ? `hash:${token}` : null,
    ),
    createInitialPlaceholderPassword: vi.fn(() => 'random-placeholder-secret-value'),
  };
  const users = {
    findByNormalizedEmail: vi.fn(async (email) => usersByEmail.get(email) ?? null),
    findById: vi.fn(async (id) => usersById.get(String(id)) ?? null),
    createInvitedEmployee: vi.fn(async (user) => {
      const created = {
        _id: `65f0000000000000000000${String(nextId++).padStart(2, '0')}`,
        ...user,
      };
      usersById.set(String(created._id), created);
      usersByEmail.set(created.normalizedEmail, created);
      return created;
    }),
    activatePendingEmployee: vi.fn(async (id, passwordHash) => {
      const user = usersById.get(String(id));
      if (!user || user.status !== 'pendingActivation') return 0;
      user.passwordHash = passwordHash;
      user.status = 'active';
      return 1;
    }),
    updateActivePassword: vi.fn(async (id, passwordHash) => {
      const user = usersById.get(String(id));
      if (!user || user.status !== 'active') return 0;
      user.passwordHash = passwordHash;
      return 1;
    }),
  };
  const tokens = {
    create: vi.fn(async (record) => {
      const created = { id: `token-${records.length + 1}`, ...record };
      records.push(created);
      return created;
    }),
    findByHash: vi.fn(async (hash) => records.find((record) => record.tokenHash === hash) ?? null),
    findPendingForUser: vi.fn(
      async (id, purpose, at) =>
        records.find(
          (record) =>
            String(record.userId) === String(id) &&
            record.purpose === purpose &&
            record.state === 'pending' &&
            record.expiresAt > at,
        ) ?? null,
    ),
    findLatestForUser: vi.fn(
      async (id, purpose) =>
        records
          .filter((record) => String(record.userId) === String(id) && record.purpose === purpose)
          .sort((left, right) => right.createdAt - left.createdAt)[0] ?? null,
    ),
    revokePendingForUser: vi.fn(async (id, purpose, at) => {
      let modified = 0;
      for (const record of records) {
        if (
          String(record.userId) === String(id) &&
          record.purpose === purpose &&
          record.state === 'pending'
        ) {
          record.state = 'revoked';
          record.revokedAt = at;
          record.revocationReason = 'replaced';
          modified += 1;
        }
      }
      return modified;
    }),
    consume: vi.fn(async (hash, purpose, at) => {
      const record = records.find(
        (item) =>
          item.tokenHash === hash &&
          item.purpose === purpose &&
          item.state === 'pending' &&
          item.expiresAt > at,
      );
      if (!record) return null;
      record.state = 'consumed';
      record.consumedAt = at;
      return record;
    }),
  };
  const sessions = { revokeAllForUser: vi.fn().mockResolvedValue(2) };
  const withTransaction = vi.fn(async (work) => {
    const recordsSnapshot = structuredClone(records);
    const usersByIdSnapshot = structuredClone([...usersById.entries()]);
    const usersByEmailSnapshot = structuredClone([...usersByEmail.entries()]);
    try {
      return await work({ transaction: true });
    } catch (error) {
      records.splice(0, records.length, ...recordsSnapshot);
      usersById.clear();
      for (const [key, value] of usersByIdSnapshot) usersById.set(key, value);
      usersByEmail.clear();
      for (const [key, value] of usersByEmailSnapshot) usersByEmail.set(key, value);
      throw error;
    }
  });
  const service = createEmployeeCredentialsService({
    users,
    tokens,
    sessions,
    passwords,
    credentials,
    withTransaction,
    securityEvents: events,
    clock: () => now,
  });
  return { service, users, tokens, records, sessions, passwords, credentials, events, usersById };
}

describe('Identity employee invitations and password recovery', () => {
  let harness;

  beforeEach(() => {
    harness = setup();
  });

  it('creates a normalized pending employee invitation with a hashed token and exact 24-hour expiry', async () => {
    const result = await harness.service.inviteEmployee({
      actor: admin,
      email: ' Rep@Example.com ',
      role: 'Sales Representative',
    });
    expect(result.user).toMatchObject({
      email: 'rep@example.com',
      role: 'Sales Representative',
      status: 'pendingActivation',
    });
    expect(result.invitationToken).toBe('one-time-token-01');
    expect(result.expiresAt.getTime()).toBe(1_700_000_000_000 + 24 * 60 * 60 * 1000);
    expect(harness.records[0]).toMatchObject({
      tokenHash: 'hash:one-time-token-01',
      purpose: 'invitation',
      createdBy: admin.userId,
      state: 'pending',
    });
    expect(harness.records[0].tokenHash).not.toBe(result.invitationToken);
    expect(JSON.stringify(harness.events.record.mock.calls)).not.toContain(result.invitationToken);
    expect(result.user).not.toHaveProperty('passwordHash');
  });

  it('rejects non-Admin invitation and unsupported roles', async () => {
    await expect(
      harness.service.inviteEmployee({
        actor: { ...admin, role: 'Sales Manager' },
        email: 'x@y.z',
        role: 'Admin',
      }),
    ).rejects.toBeInstanceOf(IdentityAccessDeniedError);
    await expect(
      harness.service.inviteEmployee({ actor: admin, email: 'x@y.z', role: 'Owner' }),
    ).rejects.toThrow(TypeError);
    expect(harness.users.createInvitedEmployee).not.toHaveBeenCalled();
  });

  it('rejects existing active accounts and live invitations without changing them', async () => {
    harness = setup({ initialUsers: [existingUser()] });
    await expect(
      harness.service.inviteEmployee({
        actor: admin,
        email: 'rep@example.com',
        role: 'Sales Representative',
      }),
    ).rejects.toBeInstanceOf(EmployeeEmailUnavailableError);

    harness = setup({ initialUsers: [existingUser({ status: 'pendingActivation' })] });
    harness.records.push({
      tokenHash: 'old-hash',
      userId: employeeId,
      purpose: 'invitation',
      state: 'pending',
      createdAt: new Date(1_699_999_000_000),
      expiresAt: new Date(1_700_000_000_000 + 60_000),
    });
    await expect(
      harness.service.inviteEmployee({
        actor: admin,
        email: 'rep@example.com',
        role: 'Sales Representative',
      }),
    ).rejects.toBeInstanceOf(InvitationAlreadyPendingError);
    expect(harness.records[0].state).toBe('pending');
  });

  it('replaces an expired pending invitation but will not change the assigned role', async () => {
    harness = setup({ initialUsers: [existingUser({ status: 'pendingActivation' })] });
    harness.records.push({
      tokenHash: 'expired-hash',
      userId: employeeId,
      purpose: 'invitation',
      state: 'pending',
      createdAt: new Date(1_600_000_000_000),
      expiresAt: new Date(1_699_999_000_000),
    });
    const result = await harness.service.inviteEmployee({
      actor: admin,
      email: 'rep@example.com',
      role: 'Sales Representative',
    });
    expect(result.invitationToken).toBe('one-time-token-01');
    expect(harness.records[0]).toMatchObject({ state: 'revoked', revocationReason: 'replaced' });

    await expect(
      harness.service.inviteEmployee({
        actor: admin,
        email: 'rep@example.com',
        role: 'Marketing Manager',
      }),
    ).rejects.toBeInstanceOf(EmployeeEmailUnavailableError);
  });

  it('accepts a valid invitation without changing its assigned role and consumes it once', async () => {
    const invite = await harness.service.inviteEmployee({
      actor: admin,
      email: 'new@example.com',
      role: 'Marketing Manager',
    });
    const userId = invite.user.id;
    const accepted = await harness.service.acceptInvitation({
      token: invite.invitationToken,
      password: 'A strong passphrase 2026',
    });
    expect(accepted.user).toMatchObject({
      id: userId,
      email: 'new@example.com',
      role: 'Marketing Manager',
      status: 'active',
    });
    expect(harness.usersById.get(userId).passwordHash).toBe('bcrypt:A strong passphrase 2026');
    expect(harness.records[0].state).toBe('consumed');
    await expect(
      harness.service.acceptInvitation({
        token: invite.invitationToken,
        password: 'Another strong passphrase 2026',
      }),
    ).rejects.toBeInstanceOf(InvitationInvalidError);
  });

  it('rejects expired, malformed, revoked, and deactivated-account invitations', async () => {
    const invite = await harness.service.inviteEmployee({
      actor: admin,
      email: 'new@example.com',
      role: 'Sales Manager',
    });
    harness.records[0].expiresAt = new Date(1_699_999_999_999);
    await expect(
      harness.service.acceptInvitation({
        token: invite.invitationToken,
        password: 'A strong passphrase 2026',
      }),
    ).rejects.toBeInstanceOf(InvitationInvalidError);
    await expect(
      harness.service.acceptInvitation({
        token: 'malformed',
        password: 'A strong passphrase 2026',
      }),
    ).rejects.toBeInstanceOf(InvitationInvalidError);

    harness.records[0].expiresAt = new Date(1_700_000_000_000 + 100_000);
    harness.records[0].state = 'revoked';
    await expect(
      harness.service.acceptInvitation({
        token: invite.invitationToken,
        password: 'A strong passphrase 2026',
      }),
    ).rejects.toBeInstanceOf(InvitationInvalidError);

    harness.records[0].state = 'pending';
    const user = harness.usersById.get(invite.user.id);
    user.status = 'deactivated';
    await expect(
      harness.service.acceptInvitation({
        token: invite.invitationToken,
        password: 'A strong passphrase 2026',
      }),
    ).rejects.toBeInstanceOf(InvitationInvalidError);
    expect(harness.records[0].state).toBe('pending');
  });

  it('enforces the existing password policy for invitation acceptance', async () => {
    await expect(
      harness.service.acceptInvitation({ token: 'malformed', password: 'short' }),
    ).rejects.toThrow(/at least 12 characters/u);
  });

  it('initiates only active-user resets and makes a newer reset invalidate the previous token', async () => {
    harness = setup({ initialUsers: [existingUser()] });
    const first = await harness.service.initiatePasswordReset({ actor: admin, userId: employeeId });
    const second = await harness.service.initiatePasswordReset({
      actor: admin,
      userId: employeeId,
    });
    expect(first.expiresAt.getTime()).toBe(1_700_000_000_000 + 30 * 60 * 1000);
    expect(harness.records[0]).toMatchObject({ state: 'revoked', revocationReason: 'replaced' });
    expect(harness.records[1]).toMatchObject({
      tokenHash: `hash:${second.resetToken}`,
      createdBy: admin.userId,
      purpose: 'passwordReset',
      state: 'pending',
    });
    expect(JSON.stringify(harness.events.record.mock.calls)).not.toContain(second.resetToken);
    await expect(
      harness.service.initiatePasswordReset({ actor: admin, userId: '65f000000000000000000099' }),
    ).rejects.toBeInstanceOf(PasswordResetUnavailableError);

    for (const status of ['pendingActivation', 'deactivated']) {
      harness = setup({ initialUsers: [existingUser({ status })] });
      await expect(
        harness.service.initiatePasswordReset({ actor: admin, userId: employeeId }),
      ).rejects.toBeInstanceOf(PasswordResetUnavailableError);
      expect(harness.tokens.create).not.toHaveBeenCalled();
    }
  });

  it('completes reset, preserves role and status, and revokes every active session', async () => {
    harness = setup({ initialUsers: [existingUser()] });
    const initiated = await harness.service.initiatePasswordReset({
      actor: admin,
      userId: employeeId,
    });
    await expect(
      harness.service.completePasswordReset({
        token: initiated.resetToken,
        password: 'A reset passphrase 2026',
      }),
    ).resolves.toEqual({ completed: true });
    expect(harness.usersById.get(employeeId)).toMatchObject({
      role: 'Sales Representative',
      status: 'active',
      passwordHash: 'bcrypt:A reset passphrase 2026',
    });
    expect(harness.sessions.revokeAllForUser).toHaveBeenCalledWith(
      employeeId,
      'security',
      new Date(1_700_000_000_000),
      expect.anything(),
    );
    expect(harness.records[0].state).toBe('consumed');
    await expect(
      harness.service.completePasswordReset({
        token: initiated.resetToken,
        password: 'A second reset passphrase 2026',
      }),
    ).rejects.toBeInstanceOf(PasswordResetInvalidError);
  });

  it('rejects expired and malformed resets without changing the password', async () => {
    harness = setup({ initialUsers: [existingUser()] });
    const initiated = await harness.service.initiatePasswordReset({
      actor: admin,
      userId: employeeId,
    });
    harness.records[0].expiresAt = new Date(1_699_999_999_999);
    await expect(
      harness.service.completePasswordReset({
        token: initiated.resetToken,
        password: 'A reset passphrase 2026',
      }),
    ).rejects.toBeInstanceOf(PasswordResetInvalidError);
    await expect(
      harness.service.completePasswordReset({ token: 'bad', password: 'A reset passphrase 2026' }),
    ).rejects.toBeInstanceOf(PasswordResetInvalidError);
    expect(harness.usersById.get(employeeId).passwordHash).toBeUndefined();
  });

  it('rolls back reset-token consumption when the account becomes unavailable', async () => {
    harness = setup({ initialUsers: [existingUser()] });
    const initiated = await harness.service.initiatePasswordReset({
      actor: admin,
      userId: employeeId,
    });
    harness.usersById.get(employeeId).status = 'deactivated';
    await expect(
      harness.service.completePasswordReset({
        token: initiated.resetToken,
        password: 'A reset passphrase 2026',
      }),
    ).rejects.toBeInstanceOf(PasswordResetInvalidError);
    expect(harness.records[0].state).toBe('pending');
    expect(harness.usersById.get(employeeId).passwordHash).toBeUndefined();
    expect(harness.sessions.revokeAllForUser).not.toHaveBeenCalled();
  });
});
