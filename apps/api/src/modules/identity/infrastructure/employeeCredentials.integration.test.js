import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../../config/env.js';
import { User } from './user.model.js';
import { Session } from './session.model.js';
import { OneTimeToken } from './oneTimeToken.model.js';
import { passwordService } from './password.service.js';
import { createIdentityRuntime } from './runtime.js';

const dbName = `mp_employee_credentials_${randomUUID().slice(0, 12)}`;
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
let admin;
let employee;
let now;
let connected = false;

const adminActor = () => ({ userId: String(admin._id), role: 'Admin' });

describe('Identity employee credentials persistence integration', () => {
  beforeAll(async () => {
    await mongoose.connect(testUri.toString(), { serverSelectionTimeoutMS: 3000 });
    connected = true;
    await Promise.all([User.init(), Session.init(), OneTimeToken.init()]);
    now = Date.UTC(2026, 0, 1);
    runtime = createIdentityRuntime({ config, logger, clock: () => now });
    admin = await User.create({
      email: 'admin@example.test',
      passwordHash: await passwordService.hash('Temporary admin fixture passphrase'),
      role: 'Admin',
      status: 'active',
      mfa: { status: 'required' },
    });
  });

  beforeEach(async () => {
    if (!connected) return;
    await Promise.all([Session.deleteMany({}), OneTimeToken.deleteMany({})]);
    if (employee?._id) await User.deleteOne({ _id: employee._id });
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

  it('creates and accepts an invitation atomically, stores only the hash, and creates no session', async () => {
    const invited = await runtime.employeeCredentials.inviteEmployee({
      actor: adminActor(),
      email: ' Invitee@Example.test ',
      role: 'Sales Representative',
    });
    employee = await User.findOne({ normalizedEmail: 'invitee@example.test' }).select(
      '+passwordHash',
    );
    expect(employee).toMatchObject({
      role: 'Sales Representative',
      status: 'pendingActivation',
    });
    const tokenRecord = await OneTimeToken.findOne({ userId: employee._id })
      .select('+tokenHash')
      .lean();
    expect(tokenRecord.tokenHash).not.toBe(invited.invitationToken);
    expect(tokenRecord.expiresAt.getTime() - tokenRecord.createdAt.getTime()).toBe(
      24 * 60 * 60 * 1000,
    );
    expect(JSON.stringify(tokenRecord)).not.toContain(invited.invitationToken);

    const accepted = await runtime.employeeCredentials.acceptInvitation({
      token: invited.invitationToken,
      password: 'Invitee initial passphrase 2026',
    });
    expect(accepted.user).toMatchObject({ status: 'active', role: 'Sales Representative' });
    expect(await OneTimeToken.countDocuments({ userId: employee._id, state: 'consumed' })).toBe(1);
    expect(await Session.countDocuments({ userId: employee._id })).toBe(0);
    const activatedEmployee = await User.findById(employee._id).select('+passwordHash');
    expect(
      await passwordService.verify(
        'Invitee initial passphrase 2026',
        activatedEmployee.passwordHash,
      ),
    ).toBe(true);
  });

  it('makes a newly activated Sales Representative available to assignment selectors', async () => {
    const invited = await runtime.employeeCredentials.inviteEmployee({
      actor: adminActor(),
      email: 'new-rep@example.test',
      role: 'Sales Representative',
    });
    const pending = await User.findOne({ normalizedEmail: 'new-rep@example.test' });
    employee = pending;
    expect(await runtime.employeeDirectory.listActiveSalesRepresentatives()).not.toContainEqual(
      expect.objectContaining({ id: String(pending._id) }),
    );
    await runtime.employeeCredentials.acceptInvitation({
      token: invited.invitationToken,
      password: 'New representative passphrase 2026',
    });
    expect(await runtime.employeeDirectory.listActiveSalesRepresentatives()).toContainEqual({
      id: String(pending._id),
      email: 'new-rep@example.test',
    });
  });

  it('allows only one concurrent invitation acceptance', async () => {
    const invited = await runtime.employeeCredentials.inviteEmployee({
      actor: adminActor(),
      email: 'Concurrent@Example.test',
      role: 'Sales Manager',
    });
    employee = await User.findOne({ normalizedEmail: 'concurrent@example.test' });
    const attempts = await Promise.allSettled([
      runtime.employeeCredentials.acceptInvitation({
        token: invited.invitationToken,
        password: 'First invite passphrase 2026',
      }),
      runtime.employeeCredentials.acceptInvitation({
        token: invited.invitationToken,
        password: 'Second invite passphrase 2026',
      }),
    ]);
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(1);
    expect(await OneTimeToken.countDocuments({ userId: employee._id, state: 'consumed' })).toBe(1);
    expect(
      await User.countDocuments({ normalizedEmail: 'concurrent@example.test', status: 'active' }),
    ).toBe(1);
  });

  it('rolls back invitation consumption when the invited account was deactivated', async () => {
    const invited = await runtime.employeeCredentials.inviteEmployee({
      actor: adminActor(),
      email: 'DeactivatedInvite@Example.test',
      role: 'Sales Manager',
    });
    employee = await User.findOne({ normalizedEmail: 'deactivatedinvite@example.test' });
    await User.updateOne({ _id: employee._id }, { $set: { status: 'deactivated' } });
    await expect(
      runtime.employeeCredentials.acceptInvitation({
        token: invited.invitationToken,
        password: 'Invite attempt passphrase 2026',
      }),
    ).rejects.toMatchObject({ name: 'InvitationInvalidError' });
    expect(await OneTimeToken.countDocuments({ userId: employee._id, state: 'pending' })).toBe(1);
    expect(await User.countDocuments({ _id: employee._id, status: 'deactivated' })).toBe(1);
    expect(await Session.countDocuments({ userId: employee._id })).toBe(0);
  });

  it('replaces expired invitations and rejects the old token', async () => {
    const first = await runtime.employeeCredentials.inviteEmployee({
      actor: adminActor(),
      email: 'Replace@Example.test',
      role: 'Marketing Manager',
    });
    employee = await User.findOne({ normalizedEmail: 'replace@example.test' });
    await OneTimeToken.updateOne(
      { userId: employee._id, purpose: 'invitation' },
      { $set: { expiresAt: new Date(now - 1) } },
    );
    const replacement = await runtime.employeeCredentials.inviteEmployee({
      actor: adminActor(),
      email: 'replace@example.test',
      role: 'Marketing Manager',
    });
    await expect(
      runtime.employeeCredentials.acceptInvitation({
        token: first.invitationToken,
        password: 'First invite passphrase 2026',
      }),
    ).rejects.toMatchObject({ name: 'InvitationInvalidError' });
    await expect(
      runtime.employeeCredentials.acceptInvitation({
        token: replacement.invitationToken,
        password: 'Replacement invite passphrase 2026',
      }),
    ).resolves.toMatchObject({ user: { status: 'active' } });
  });

  it('creates and completes reset tokens atomically and revokes all previous device sessions', async () => {
    const invited = await runtime.employeeCredentials.inviteEmployee({
      actor: adminActor(),
      email: 'Reset@Example.test',
      role: 'Sales Representative',
    });
    await runtime.employeeCredentials.acceptInvitation({
      token: invited.invitationToken,
      password: 'Initial reset passphrase 2026',
    });
    employee = await User.findOne({ normalizedEmail: 'reset@example.test' });
    const firstSession = await runtime.auth.login({
      email: employee.email,
      password: 'Initial reset passphrase 2026',
    });
    const secondSession = await runtime.auth.login({
      email: employee.email,
      password: 'Initial reset passphrase 2026',
    });
    expect(await Session.countDocuments({ userId: employee._id, revokedAt: null })).toBe(2);

    const initiated = await runtime.employeeCredentials.initiatePasswordReset({
      actor: adminActor(),
      userId: String(employee._id),
    });
    const tokenRecord = await OneTimeToken.findOne({
      userId: employee._id,
      purpose: 'passwordReset',
    })
      .select('+tokenHash')
      .lean();
    expect(tokenRecord.tokenHash).not.toBe(initiated.resetToken);
    expect(tokenRecord.expiresAt.getTime() - tokenRecord.createdAt.getTime()).toBe(30 * 60 * 1000);

    await runtime.employeeCredentials.completePasswordReset({
      token: initiated.resetToken,
      password: 'New reset passphrase 2026',
    });
    expect(
      await User.countDocuments({
        _id: employee._id,
        status: 'active',
        role: 'Sales Representative',
      }),
    ).toBe(1);
    expect(await Session.countDocuments({ userId: employee._id, revokedAt: null })).toBe(0);
    expect(
      await Session.countDocuments({ userId: employee._id, revocationReason: 'security' }),
    ).toBe(2);
    await expect(runtime.auth.refresh(firstSession.refreshToken)).rejects.toMatchObject({
      name: 'SessionRefreshFailedError',
    });
    await expect(runtime.auth.refresh(secondSession.refreshToken)).rejects.toMatchObject({
      name: 'SessionRefreshFailedError',
    });
    await expect(
      runtime.auth.authenticateAccessToken(secondSession.accessToken),
    ).rejects.toMatchObject({
      name: 'AuthenticationFailedError',
    });
    expect(
      await passwordService.verify(
        'New reset passphrase 2026',
        (await User.findById(employee._id).select('+passwordHash')).passwordHash,
      ),
    ).toBe(true);
  });

  it('allows one concurrent reset completion and only the newest reset token', async () => {
    const invited = await runtime.employeeCredentials.inviteEmployee({
      actor: adminActor(),
      email: 'ResetRace@Example.test',
      role: 'Sales Representative',
    });
    await runtime.employeeCredentials.acceptInvitation({
      token: invited.invitationToken,
      password: 'Initial race passphrase 2026',
    });
    employee = await User.findOne({ normalizedEmail: 'resetrace@example.test' });

    const first = await runtime.employeeCredentials.initiatePasswordReset({
      actor: adminActor(),
      userId: String(employee._id),
    });
    const latest = await runtime.employeeCredentials.initiatePasswordReset({
      actor: adminActor(),
      userId: String(employee._id),
    });
    await expect(
      runtime.employeeCredentials.completePasswordReset({
        token: first.resetToken,
        password: 'Old race reset passphrase 2026',
      }),
    ).rejects.toMatchObject({ name: 'PasswordResetInvalidError' });

    const attempts = await Promise.allSettled([
      runtime.employeeCredentials.completePasswordReset({
        token: latest.resetToken,
        password: 'Latest race reset passphrase 2026',
      }),
      runtime.employeeCredentials.completePasswordReset({
        token: latest.resetToken,
        password: 'Other race reset passphrase 2026',
      }),
    ]);
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(1);
    expect(
      await OneTimeToken.countDocuments({
        userId: employee._id,
        purpose: 'passwordReset',
        state: 'consumed',
      }),
    ).toBe(1);
  });

  it('rolls back reset consumption when the target becomes unavailable', async () => {
    const invited = await runtime.employeeCredentials.inviteEmployee({
      actor: adminActor(),
      email: 'UnavailableReset@Example.test',
      role: 'Sales Representative',
    });
    await runtime.employeeCredentials.acceptInvitation({
      token: invited.invitationToken,
      password: 'Initial unavailable passphrase 2026',
    });
    employee = await User.findOne({ normalizedEmail: 'unavailablereset@example.test' }).select(
      '+passwordHash',
    );
    const originalPasswordHash = employee.passwordHash;
    const initiated = await runtime.employeeCredentials.initiatePasswordReset({
      actor: adminActor(),
      userId: String(employee._id),
    });
    await User.updateOne({ _id: employee._id }, { $set: { status: 'deactivated' } });
    await expect(
      runtime.employeeCredentials.completePasswordReset({
        token: initiated.resetToken,
        password: 'Reset attempt passphrase 2026',
      }),
    ).rejects.toMatchObject({ name: 'PasswordResetInvalidError' });
    expect(
      await OneTimeToken.countDocuments({
        userId: employee._id,
        purpose: 'passwordReset',
        state: 'pending',
      }),
    ).toBe(1);
    const unchanged = await User.findById(employee._id).select('+passwordHash');
    expect(unchanged.passwordHash).toBe(originalPasswordHash);
    expect(unchanged.status).toBe('deactivated');
  });

  it('does not issue reset tokens for pending or deactivated accounts', async () => {
    for (const status of ['pendingActivation', 'deactivated']) {
      employee = await User.create({
        email: `${status}@example.test`,
        passwordHash: await passwordService.hash('Account state fixture passphrase'),
        role: 'Sales Representative',
        status,
        mfa: { status: 'notEnabled' },
      });
      await expect(
        runtime.employeeCredentials.initiatePasswordReset({
          actor: adminActor(),
          userId: String(employee._id),
        }),
      ).rejects.toMatchObject({ name: 'PasswordResetUnavailableError' });
      expect(await OneTimeToken.countDocuments({ userId: employee._id })).toBe(0);
      await User.deleteOne({ _id: employee._id });
      employee = undefined;
    }
  });

  it('does not log raw tokens or password values', async () => {
    const invited = await runtime.employeeCredentials.inviteEmployee({
      actor: adminActor(),
      email: 'LogCheck@Example.test',
      role: 'Sales Representative',
    });
    await runtime.employeeCredentials.acceptInvitation({
      token: invited.invitationToken,
      password: 'Initial log check passphrase 2026',
    });
    employee = await User.findOne({ normalizedEmail: 'logcheck@example.test' });
    const reset = await runtime.employeeCredentials.initiatePasswordReset({
      actor: adminActor(),
      userId: String(employee._id),
    });
    const eventText = JSON.stringify(logger.info.mock.calls);
    expect(eventText).not.toContain(invited.invitationToken);
    expect(eventText).not.toContain(reset.resetToken);
    expect(eventText).not.toContain('LogCheck@Example.test');
    expect(eventText).not.toContain('Initial log check passphrase 2026');
  });
});
