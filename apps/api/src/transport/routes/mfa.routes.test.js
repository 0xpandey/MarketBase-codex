import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { registerErrorHandlers, registerMiddleware } from '../../app/registerMiddleware.js';
import {
  MfaOperationDeniedError,
  MfaVerificationFailedError,
} from '../../modules/identity/index.js';
import { createMfaRouter } from './mfa.routes.js';
import { createPublicCredentialRateLimiter } from '../../modules/identity/application/publicCredentialRateLimiter.js';

const config = { NODE_ENV: 'development' };

function makeApp({ role = 'Sales Representative', mfaOverrides = {}, authOverrides = {} } = {}) {
  const authRuntime = {
    auth: {
      authenticateAccessToken: vi.fn().mockResolvedValue({
        userId: '65f000000000000000000001',
        sessionId: '65f000000000000000000002',
        role,
      }),
      completeAdminMfaEnrollment: vi.fn().mockResolvedValue({
        accessToken: 'session-access-token',
        refreshToken: 'session-refresh-token',
        csrfToken: 'session-csrf-token',
        user: { id: '65f000000000000000000003', role: 'Admin' },
        recoveryCodes: ['one-time-recovery-code'],
      }),
      completeMfaLogin: vi.fn().mockResolvedValue({
        accessToken: 'session-access-token',
        refreshToken: 'session-refresh-token',
        csrfToken: 'session-csrf-token',
        user: { id: '65f000000000000000000001', role },
      }),
      ...authOverrides,
    },
    mfa: {
      beginAdminEnrollment: vi.fn().mockResolvedValue({
        secret: 'FIRST_DISPLAY_ONLY_SECRET',
        provisioningUri: 'otpauth://totp/MarketPulse:admin@example.test?secret=x',
        challengeToken: 'enrollment-verify-challenge',
        expiresAt: new Date('2026-01-01T00:05:00.000Z'),
      }),
      beginEmployeeEnrollment: vi.fn().mockResolvedValue({
        secret: 'EMPLOYEE_FIRST_DISPLAY_SECRET',
        provisioningUri: 'otpauth://totp/MarketPulse:user@example.test?secret=x',
      }),
      verifyEmployeeEnrollment: vi.fn().mockResolvedValue({ recoveryCodes: ['code-one'] }),
      regenerateRecoveryCodes: vi.fn().mockResolvedValue({ recoveryCodes: ['new-code-one'] }),
      disableEmployeeMfa: vi.fn().mockResolvedValue({ disabled: true }),
      ...mfaOverrides,
    },
    csrfTokens: {
      verifyCsrfToken: vi.fn((cookie, header) => cookie === header),
    },
    publicCredentialRateLimiter: createPublicCredentialRateLimiter({
      keyForToken: (token) => token,
      keyForIp: (ip) => ip,
    }),
  };
  const appLogger = { error: vi.fn() };
  const app = express();
  registerMiddleware(app, { config });
  app.use('/api/v1/auth', createMfaRouter({ authRuntime, config }));
  registerErrorHandlers(app, { appLogger });
  return { app, authRuntime };
}

describe('MFA HTTP routes', () => {
  it('returns Admin enrollment data only through a restricted challenge and sets normal cookies after verification', async () => {
    const { app, authRuntime } = makeApp();
    const started = await request(app)
      .post('/api/v1/auth/mfa/enrollment/start')
      .send({ challengeToken: 'password-verified-restricted-challenge' });
    expect(started.status).toBe(200);
    expect(started.headers['cache-control']).toBe('no-store');
    expect(started.body.data).toMatchObject({
      secret: 'FIRST_DISPLAY_ONLY_SECRET',
      challengeToken: 'enrollment-verify-challenge',
    });
    expect(authRuntime.auth.completeAdminMfaEnrollment).not.toHaveBeenCalled();

    const verified = await request(app)
      .post('/api/v1/auth/mfa/enrollment/verify')
      .send({ challengeToken: 'enrollment-verify-challenge', code: '123456' });
    expect(verified.status).toBe(200);
    expect(verified.headers['set-cookie']).toHaveLength(2);
    expect(verified.body.data).toMatchObject({
      accessToken: 'session-access-token',
      recoveryCodes: ['one-time-recovery-code'],
      user: { role: 'Admin' },
    });
    expect(verified.body).not.toHaveProperty('data.refreshToken');
  });

  it('completes MFA login with a normal session only after factor verification', async () => {
    const { app, authRuntime } = makeApp();
    const response = await request(app)
      .post('/api/v1/auth/mfa/verify')
      .send({ challengeToken: 'restricted-login-challenge', code: '123456' });
    expect(response.status).toBe(200);
    expect(authRuntime.auth.completeMfaLogin).toHaveBeenCalledWith({
      challengeToken: 'restricted-login-challenge',
      code: '123456',
      ip: expect.any(String),
    });
    expect(response.headers['set-cookie']).toHaveLength(2);
    expect(response.body.data).not.toHaveProperty('recoveryCodes');
  });

  it('requires access authentication and CSRF when the refresh cookie is present', async () => {
    const { app, authRuntime } = makeApp();
    const unauthenticated = await request(app)
      .post('/api/v1/auth/mfa/employee/enrollment/start')
      .send({ password: 'current password' });
    expect(unauthenticated.status).toBe(401);
    expect(authRuntime.mfa.beginEmployeeEnrollment).not.toHaveBeenCalled();

    const csrfRejected = await request(app)
      .post('/api/v1/auth/mfa/employee/enrollment/start')
      .set('Authorization', 'Bearer existing-access-token')
      .set('Cookie', 'marketpulse_refresh=refresh; marketpulse_csrf=csrf-cookie')
      .send({ password: 'current password' });
    expect(csrfRejected.status).toBe(403);
    expect(authRuntime.mfa.beginEmployeeEnrollment).not.toHaveBeenCalled();
  });

  it('uses the authenticated user ID for optional MFA and exposes recovery codes only after verified enrollment', async () => {
    const { app, authRuntime } = makeApp();
    const spoofed = await request(app)
      .post('/api/v1/auth/mfa/employee/enrollment/start')
      .set('Authorization', 'Bearer employee-access-token')
      .send({ password: 'current password', userId: 'attacker-controlled-id' });
    expect(spoofed.status).toBe(400);
    expect(authRuntime.mfa.beginEmployeeEnrollment).not.toHaveBeenCalled();
    const started = await request(app)
      .post('/api/v1/auth/mfa/employee/enrollment/start')
      .set('Authorization', 'Bearer employee-access-token')
      .send({ password: 'current password' });
    expect(started.status).toBe(200);
    expect(authRuntime.mfa.beginEmployeeEnrollment).toHaveBeenCalledWith({
      userId: '65f000000000000000000001',
      password: 'current password',
      ip: expect.any(String),
    });

    const verified = await request(app)
      .post('/api/v1/auth/mfa/employee/enrollment/verify')
      .set('Authorization', 'Bearer employee-access-token')
      .send({ code: '123456' });
    expect(verified.status).toBe(200);
    expect(verified.body.data.recoveryCodes).toEqual(['code-one']);
  });

  it('returns generic authentication errors and rejects Admin optional MFA disable', async () => {
    const failedApp = makeApp({
      authOverrides: {
        completeMfaLogin: vi.fn().mockRejectedValue(new MfaVerificationFailedError()),
      },
    });
    const failed = await request(failedApp.app)
      .post('/api/v1/auth/mfa/verify')
      .send({ challengeToken: 'challenge', code: '000000' });
    expect(failed.status).toBe(401);
    expect(failed.body.error.message).toBe('Authentication failed.');

    const adminApp = makeApp({
      role: 'Admin',
      mfaOverrides: {
        disableEmployeeMfa: vi.fn().mockRejectedValue(new MfaOperationDeniedError()),
      },
    });
    const denied = await request(adminApp.app)
      .post('/api/v1/auth/mfa/disable')
      .set('Authorization', 'Bearer admin-access-token')
      .send({ password: 'proof', code: '123456' });
    expect(denied.status).toBe(403);
  });
});
