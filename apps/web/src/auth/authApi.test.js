import { describe, expect, it, vi } from 'vitest';
import { AuthApiError, createAuthApi } from './authApi.js';

function response(status, payload) {
  return { status, ok: status >= 200 && status < 300, json: vi.fn().mockResolvedValue(payload) };
}

describe('authentication API client', () => {
  it('includes credentials and sends CSRF and access headers on protected requests', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(200, { data: { accessToken: 'next' } }));
    const api = createAuthApi({ baseUrl: 'http://127.0.0.1:5000/api/v1', fetchImpl });

    await api.refresh('signed-csrf');

    expect(fetchImpl).toHaveBeenCalledWith('http://127.0.0.1:5000/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-CSRF-Token': 'signed-csrf',
      },
      body: '{}',
    });

    fetchImpl.mockResolvedValueOnce(response(200, { data: { user: { id: 'id' } } }));
    await api.currentUser('memory-access-token');
    expect(fetchImpl.mock.calls[1][1].headers.Authorization).toBe('Bearer memory-access-token');
  });

  it('uses the established login, MFA, CSRF, identity, and employee MFA contracts', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(200, { data: { ok: true } }));
    const api = createAuthApi({ baseUrl: '/api/v1', fetchImpl });

    await api.bootstrapCsrf();
    await api.login('person@example.test', 'password');
    await api.startAdminEnrollment('restricted-challenge', 'csrf');
    await api.verifyMfa('restricted-challenge', 'recovery-code', 'csrf');
    await api.startEmployeeEnrollment('password', 'access', 'csrf');
    await api.verifyEmployeeEnrollment('123456', 'access', 'csrf');
    await api.regenerateRecoveryCodes('password', '123456', 'access', 'csrf');
    await api.disableEmployeeMfa('password', '123456', 'access', 'csrf');
    await api.logout('csrf');

    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/auth/csrf',
      '/api/v1/auth/login',
      '/api/v1/auth/mfa/enrollment/start',
      '/api/v1/auth/mfa/verify',
      '/api/v1/auth/mfa/employee/enrollment/start',
      '/api/v1/auth/mfa/employee/enrollment/verify',
      '/api/v1/auth/mfa/recovery-codes/regenerate',
      '/api/v1/auth/mfa/disable',
      '/api/v1/auth/logout',
    ]);
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body)).toEqual({
      email: 'person@example.test',
      password: 'password',
    });
    expect(JSON.parse(fetchImpl.mock.calls[2][1].body)).toEqual({
      challengeToken: 'restricted-challenge',
    });
    expect(JSON.parse(fetchImpl.mock.calls[3][1].body)).toEqual({
      challengeToken: 'restricted-challenge',
      code: 'recovery-code',
    });
    expect(fetchImpl.mock.calls.every(([, options]) => options.credentials === 'include')).toBe(
      true,
    );
  });

  it('accepts an invitation through the existing unauthenticated one-time credential endpoint', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(response(200, { data: { user: { status: 'active' } } }));
    const api = createAuthApi({ baseUrl: '/api/v1', fetchImpl });
    await api.acceptInvitation('one-time-token', 'a secure activation passphrase');
    expect(fetchImpl).toHaveBeenCalledWith('/api/v1/auth/invitations/accept', {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'one-time-token', password: 'a secure activation passphrase' }),
    });
  });

  it('completes a password reset through the existing unauthenticated one-time credential endpoint', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(200, { data: { completed: true } }));
    const api = createAuthApi({ baseUrl: '/api/v1', fetchImpl });

    await api.completePasswordReset('one-time-reset-token', 'a secure replacement passphrase');

    expect(fetchImpl).toHaveBeenCalledWith('/api/v1/auth/password-resets/complete', {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: 'one-time-reset-token',
        password: 'a secure replacement passphrase',
      }),
    });
  });

  it('exposes only safe status and code metadata from API failures', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response(401, {
        error: { code: 'AUTHENTICATION_FAILED', message: 'Do not surface raw backend details' },
      }),
    );
    const api = createAuthApi({ baseUrl: '/api/v1', fetchImpl });

    await expect(api.login('person@example.test', 'bad')).rejects.toMatchObject({
      name: 'AuthApiError',
      status: 401,
      code: 'AUTHENTICATION_FAILED',
      message: 'The authentication request could not be completed.',
    });
  });
});
