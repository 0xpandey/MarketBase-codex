import { describe, expect, it, vi } from 'vitest';
import { AuthApiError } from './authApi.js';
import { createAuthService } from './authService.js';
import { createAuthRefreshCoordinator } from './authRefreshCoordinator.js';

function createLocks() {
  let tail = Promise.resolve();
  return {
    request: vi.fn(async (name, callback) => {
      const previous = tail;
      let release;
      tail = new Promise((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        return await callback({ name });
      } finally {
        release();
      }
    }),
  };
}

function createChannel() {
  const listeners = new Set();
  return {
    addEventListener: (_type, listener) => listeners.add(listener),
    postMessage: vi.fn(),
    close: vi.fn(),
    dispatch(data) {
      for (const listener of listeners) listener({ data });
    },
  };
}

function setup(apiOverrides = {}) {
  const locks = createLocks();
  const channel = createChannel();
  const coordinator = createAuthRefreshCoordinator({
    navigatorObject: { locks },
    broadcastChannelFactory: () => channel,
  });
  const api = {
    bootstrapCsrf: vi.fn().mockResolvedValue({ csrfToken: 'signed-csrf-in-memory' }),
    login: vi.fn().mockResolvedValue({
      accessToken: 'access-token',
      user: { id: 'user-id', email: 'rep@example.test', role: 'Sales Representative' },
    }),
    refresh: vi.fn().mockResolvedValue({ accessToken: 'refreshed-access-token' }),
    currentUser: vi.fn().mockResolvedValue({
      data: {
        user: {
          id: 'user-id',
          email: 'rep@example.test',
          role: 'Sales Representative',
        },
      },
    }),
    logout: vi.fn().mockResolvedValue(undefined),
    startAdminEnrollment: vi.fn().mockResolvedValue({
      secret: 'totp-secret',
      provisioningUri: 'otpauth://totp/test',
      challengeToken: 'enrollment-verification-challenge',
    }),
    verifyAdminEnrollment: vi.fn().mockResolvedValue({
      accessToken: 'admin-access',
      user: { id: 'admin-id', email: 'admin@example.test', role: 'Admin' },
      recoveryCodes: ['code-a', 'code-b'],
    }),
    verifyMfa: vi.fn().mockResolvedValue({
      accessToken: 'mfa-access',
      user: { id: 'user-id', email: 'rep@example.test', role: 'Sales Representative' },
    }),
    startEmployeeEnrollment: vi
      .fn()
      .mockResolvedValue({ secret: 'employee-secret', provisioningUri: 'otpauth://totp/employee' }),
    verifyEmployeeEnrollment: vi.fn().mockResolvedValue({ recoveryCodes: ['employee-recovery'] }),
    regenerateRecoveryCodes: vi.fn().mockResolvedValue({ recoveryCodes: ['replacement-code'] }),
    disableEmployeeMfa: vi.fn().mockResolvedValue({ disabled: true }),
    ...apiOverrides,
  };
  const service = createAuthService({ api, coordinator, now: () => 1_700_000_000_000 });
  return { service, api, locks, channel, coordinator };
}

describe('in-memory authentication service', () => {
  it('restores access and authoritative identity with CSRF bootstrap and refresh under the shared lock', async () => {
    const { service, api, locks } = setup({
      bootstrapCsrf: vi
        .fn()
        .mockResolvedValueOnce({ csrfToken: 'csrf-before-refresh' })
        .mockResolvedValueOnce({ csrfToken: 'csrf-after-refresh' }),
    });

    const restored = await service.restore();

    expect(restored.user).toEqual({
      id: 'user-id',
      email: 'rep@example.test',
      role: 'Sales Representative',
    });
    expect(api.bootstrapCsrf).toHaveBeenCalledTimes(2);
    expect(api.refresh).toHaveBeenCalledWith('csrf-before-refresh');
    expect(api.currentUser).toHaveBeenCalledWith('refreshed-access-token');
    expect(locks.request).toHaveBeenCalledTimes(1);
    expect(locks.request).toHaveBeenCalledWith('marketpulse:auth-refresh', expect.any(Function));
  });

  it('establishes identity only after normal login and keeps access token private', async () => {
    const { service, api } = setup();

    const result = await service.login('rep@example.test', 'secret-password');

    expect(result.kind).toBe('authenticated');
    expect(result.session.user.role).toBe('Sales Representative');
    expect(api.currentUser).not.toHaveBeenCalled();
    expect(service.snapshot()).not.toHaveProperty('accessToken');
    expect(Object.keys(service.snapshot())).toEqual(['user', 'expiresAt']);
    expect(globalThis.localStorage.length).toBe(0);
    expect(globalThis.sessionStorage.length).toBe(0);
  });

  it('sends authenticated resource requests with the in-memory token without exposing it in snapshots', async () => {
    const { service, api } = setup({
      request: vi.fn().mockResolvedValue({ company: { _id: 'company-id' } }),
    });
    await service.login('rep@example.test', 'secret-password');
    await expect(service.request('/companies')).resolves.toEqual({
      company: { _id: 'company-id' },
    });
    expect(api.request).toHaveBeenCalledWith('/companies', { accessToken: 'access-token' });
    expect(service.snapshot()).not.toHaveProperty('accessToken');
  });

  it('keeps the Admin challenge restricted and exposes recovery codes only after verified enrollment', async () => {
    const { service, api } = setup({
      login: vi.fn().mockResolvedValue({
        mfaRequired: true,
        challengeToken: 'restricted-challenge',
        purpose: 'adminEnrollment',
      }),
      currentUser: vi.fn().mockResolvedValue({
        data: {
          user: {
            id: 'admin-id',
            email: 'admin@example.test',
            role: 'Admin',
          },
        },
      }),
    });

    const challenge = await service.login('admin@example.test', 'password');
    expect(challenge).toEqual({ kind: 'adminEnrollment', challengeToken: 'restricted-challenge' });
    expect(service.snapshot()).toBeNull();
    const setupData = await service.startAdminEnrollment(challenge.challengeToken);
    expect(setupData.secret).toBe('totp-secret');
    const verified = await service.verifyAdminEnrollment(setupData.challengeToken, '123456');
    expect(verified.session.user.role).toBe('Admin');
    expect(verified.recoveryCodes).toEqual(['code-a', 'code-b']);
    expect(api.verifyAdminEnrollment).toHaveBeenCalledWith(
      'enrollment-verification-challenge',
      '123456',
      'signed-csrf-in-memory',
    );
  });

  it('supports TOTP or recovery-code completion using the same MFA challenge endpoint', async () => {
    const { service, api } = setup({
      login: vi.fn().mockResolvedValue({
        mfaRequired: true,
        challengeToken: 'mfa-challenge',
        purpose: 'mfaLogin',
      }),
    });
    const challenge = await service.login('rep@example.test', 'password');
    expect(challenge.kind).toBe('mfaLogin');
    const restored = await service.verifyMfa(challenge.challengeToken, 'one-time-recovery-code');
    expect(restored.user.id).toBe('user-id');
    expect(api.verifyMfa).toHaveBeenCalledWith(
      'mfa-challenge',
      'one-time-recovery-code',
      'signed-csrf-in-memory',
    );
  });

  it('does not create a session when challenge verification fails', async () => {
    const { service } = setup({
      login: vi
        .fn()
        .mockResolvedValue({ mfaRequired: true, challengeToken: 'expired', purpose: 'mfaLogin' }),
      verifyMfa: vi.fn().mockRejectedValue(new AuthApiError(401, 'AUTHENTICATION_FAILED')),
    });
    const challenge = await service.login('rep@example.test', 'password');
    await expect(service.verifyMfa(challenge.challengeToken, '000000')).rejects.toMatchObject({
      status: 401,
    });
    expect(service.snapshot()).toBeNull();
  });

  it('uses CSRF and the in-memory access token for employee MFA operations', async () => {
    const { service, api } = setup();
    await service.login('rep@example.test', 'password');
    expect((await service.startEmployeeEnrollment('fresh-password')).secret).toBe(
      'employee-secret',
    );
    expect((await service.verifyEmployeeEnrollment('123456')).recoveryCodes).toEqual([
      'employee-recovery',
    ]);
    await service.regenerateRecoveryCodes('fresh-password', '123456');
    await service.disableEmployeeMfa('fresh-password', '123456');
    expect(api.startEmployeeEnrollment).toHaveBeenCalledWith(
      'fresh-password',
      'access-token',
      'signed-csrf-in-memory',
    );
    expect(api.disableEmployeeMfa).toHaveBeenCalledWith(
      'fresh-password',
      '123456',
      'access-token',
      'signed-csrf-in-memory',
    );
  });

  it('clears session on refresh failure and broadcasts only non-sensitive message types', async () => {
    const { service, api, channel } = setup({
      refresh: vi.fn().mockRejectedValue(new AuthApiError(401, 'AUTHENTICATION_FAILED')),
    });
    await expect(service.restore()).resolves.toBeNull();
    expect(service.snapshot()).toBeNull();
    expect(api.currentUser).not.toHaveBeenCalled();
    expect(channel.postMessage).toHaveBeenCalledWith({ type: 'session-expired' });
    for (const [message] of channel.postMessage.mock.calls) {
      expect(Object.keys(message)).toEqual(['type']);
    }
  });

  it('clears in-memory auth state after logout even when the request fails', async () => {
    const { service, api, channel } = setup({
      logout: vi.fn().mockRejectedValue(new Error('offline')),
    });
    await service.login('rep@example.test', 'password');
    await expect(service.logout()).rejects.toThrow();
    expect(service.snapshot()).toBeNull();
    expect(channel.postMessage).toHaveBeenCalledWith({ type: 'user-logged-out' });
    expect(api.logout).toHaveBeenCalledWith('signed-csrf-in-memory');
  });
});
