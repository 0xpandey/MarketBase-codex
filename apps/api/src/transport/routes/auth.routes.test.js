import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { registerMiddleware } from '../../app/registerMiddleware.js';
import { registerRoutes } from '../../app/registerRoutes.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { createPublicCredentialRateLimiter } from '../../modules/identity/application/publicCredentialRateLimiter.js';

const config = {
  NODE_ENV: 'development',
  CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
};

function runtime(overrides = {}) {
  return {
    auth: {
      login: vi.fn().mockResolvedValue({
        accessToken: 'access-only-in-response',
        refreshToken: 'opaque-refresh-token',
        csrfToken: 'signed-csrf-value',
        user: { id: 'user-id', email: 'rep@example.com', role: 'Sales Representative' },
      }),
      refresh: vi.fn().mockResolvedValue({
        accessToken: 'rotated-access-token',
        refreshToken: 'rotated-refresh-token',
        csrfToken: 'rotated-csrf-value',
      }),
      logout: vi.fn().mockResolvedValue(undefined),
      authenticateAccessToken: vi.fn().mockResolvedValue({
        userId: 'user-id',
        sessionId: 'session-id',
        role: 'Sales Representative',
      }),
    },
    csrfTokens: {
      verifyCsrfToken: vi.fn((cookieToken, headerToken) => cookieToken === headerToken),
    },
    rateLimiter: {
      consume: vi.fn(() => ({ allowed: true, release: vi.fn() })),
      clearIdentifier: vi.fn(),
    },
    publicCredentialRateLimiter: createPublicCredentialRateLimiter({
      keyForToken: (token) => token,
      keyForIp: (ip) => ip,
    }),
    recordRateLimit: vi.fn(),
    ...overrides,
  };
}

function createTestApp(authRuntime = runtime(), appConfig = config) {
  const app = express();
  app.use((request, response, next) => {
    response.setHeader('X-Request-Id', 'test-request');
    next();
  });
  registerMiddleware(app, { config: appConfig });
  registerRoutes(app, {
    databaseAdapter: { isReady: () => true },
    authRuntime,
    config: appConfig,
  });
  return { app, authRuntime };
}

describe('authentication HTTP routes', () => {
  it('returns access token in JSON and refresh token only in HttpOnly cookie', async () => {
    const { app, authRuntime } = createTestApp();
    const response = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'rep@example.com', password: 'A secure passphrase 2026' });
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({
      data: {
        accessToken: 'access-only-in-response',
        user: { id: 'user-id', email: 'rep@example.com', role: 'Sales Representative' },
      },
    });
    expect(response.body).not.toHaveProperty('data.refreshToken');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    const cookies = response.headers['set-cookie'];
    expect(cookies).toHaveLength(2);
    expect(cookies[0]).toContain('marketpulse_refresh=opaque-refresh-token');
    expect(cookies[0]).toContain('HttpOnly');
    expect(cookies[0]).toContain('SameSite=Lax');
    expect(cookies[0]).not.toContain('Secure');
    expect(cookies[0]).not.toMatch(/Domain=/iu);
    expect(cookies[1]).toContain('marketpulse_csrf=signed-csrf-value');
    expect(cookies[1]).not.toContain('HttpOnly');
    expect(authRuntime.auth.login).toHaveBeenCalledWith({
      email: 'rep@example.com',
      password: 'A secure passphrase 2026',
    });
    expect(authRuntime.rateLimiter.clearIdentifier).not.toHaveBeenCalled();
  });

  it('returns a restricted MFA challenge without setting a normal session cookie', async () => {
    const authRuntime = runtime({
      auth: {
        ...runtime().auth,
        login: vi.fn().mockResolvedValue({
          mfaRequired: true,
          challengeToken: 'restricted-mfa-challenge',
          purpose: 'mfaLogin',
          expiresAt: new Date('2026-01-01T00:05:00.000Z'),
        }),
      },
    });
    const response = await request(createTestApp(authRuntime).app)
      .post('/api/v1/auth/login')
      .send({ email: 'rep@example.com', password: 'A secure passphrase 2026' });
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.body).toMatchObject({
      data: {
        mfaRequired: true,
        challengeToken: 'restricted-mfa-challenge',
        purpose: 'mfaLogin',
      },
    });
    expect(response.body.data).not.toHaveProperty('accessToken');
    expect(response.body.data).not.toHaveProperty('refreshToken');
    expect(authRuntime.rateLimiter.clearIdentifier).not.toHaveBeenCalled();
  });

  it('uses generic credential errors and a retry-after response for rate limiting', async () => {
    const failedRuntime = runtime({
      auth: {
        ...runtime().auth,
        login: vi.fn().mockRejectedValue({ name: 'AuthenticationFailedError' }),
      },
    });
    const failed = await request(createTestApp(failedRuntime).app)
      .post('/api/v1/auth/login')
      .send({ email: 'unknown@example.com', password: 'A secure passphrase 2026' });
    expect(failed.status).toBe(401);
    expect(failed.body).toEqual({
      error: { code: 'AUTHENTICATION_FAILED', message: 'Authentication failed.' },
    });

    const limitedRuntime = runtime({
      rateLimiter: { consume: vi.fn(() => ({ allowed: false, retryAfter: 900, dimension: 'ip' })) },
    });
    const limited = await request(createTestApp(limitedRuntime).app)
      .post('/api/v1/auth/login')
      .send({ email: 'rep@example.com', password: 'wrong' });
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBe('900');
    expect(limitedRuntime.auth.login).not.toHaveBeenCalled();
    expect(limitedRuntime.recordRateLimit).toHaveBeenCalledOnce();
  });

  it('requires signed double-submit CSRF on refresh and rotates cookies after validation', async () => {
    const { app, authRuntime } = createTestApp();
    const refreshCookie =
      'marketpulse_refresh=opaque-refresh-token; marketpulse_csrf=signed-csrf-value';
    const missing = await request(app).post('/api/v1/auth/refresh').set('Cookie', refreshCookie);
    expect(missing.status).toBe(403);
    expect(authRuntime.auth.refresh).not.toHaveBeenCalled();

    const valid = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookie)
      .set('X-CSRF-Token', 'signed-csrf-value');
    expect(valid.status).toBe(200);
    expect(valid.body).toEqual({ data: { accessToken: 'rotated-access-token' } });
    expect(authRuntime.auth.refresh).toHaveBeenCalledWith('opaque-refresh-token');
    expect(valid.headers['set-cookie'][0]).toContain('marketpulse_refresh=rotated-refresh-token');
  });

  it('revokes through the Identity service and clears matching cookies on repeated logout', async () => {
    const { app, authRuntime } = createTestApp();
    const headers = {
      Cookie: 'marketpulse_refresh=opaque-refresh-token; marketpulse_csrf=signed-csrf-value',
      'X-CSRF-Token': 'signed-csrf-value',
    };
    const first = await request(app).post('/api/v1/auth/logout').set(headers);
    const second = await request(app).post('/api/v1/auth/logout').set(headers);
    expect(first.status).toBe(204);
    expect(second.status).toBe(204);
    expect(authRuntime.auth.logout).toHaveBeenCalledTimes(2);
    expect(first.headers['set-cookie'][0]).toContain('Path=/api/v1/auth');
    expect(first.headers['set-cookie'][0]).toContain('Max-Age=0');
    expect(first.headers['set-cookie'][0]).toContain('HttpOnly');
  });

  it('enables Secure cookies outside local HTTP development and rejects unlisted origins', async () => {
    const productionConfig = {
      ...config,
      NODE_ENV: 'production',
      CORS_ALLOWED_ORIGINS: 'https://marketpulse.example',
    };
    const production = await request(createTestApp(runtime(), productionConfig).app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://marketpulse.example')
      .send({ email: 'rep@example.com', password: 'A secure passphrase 2026' });
    expect(production.headers['set-cookie'][0]).toContain('Secure');

    const denied = await request(createTestApp().app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://attacker.example')
      .send({ email: 'rep@example.com', password: 'A secure passphrase 2026' });
    expect(denied.status).toBe(403);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('authenticates only after token verification and session validation', async () => {
    const auth = {
      authenticateAccessToken: vi
        .fn()
        .mockResolvedValue({ userId: 'u', sessionId: 's', role: 'Admin' }),
    };
    const app = express();
    app.get('/private', createAccessTokenMiddleware({ auth }), (request, response) =>
      response.json(request.auth),
    );
    const valid = await request(app).get('/private').set('Authorization', 'Bearer verified-token');
    expect(valid.status).toBe(200);
    expect(valid.body).toEqual({ userId: 'u', sessionId: 's', role: 'Admin' });
    auth.authenticateAccessToken.mockRejectedValueOnce({ name: 'AuthenticationFailedError' });
    const invalid = await request(app).get('/private').set('Authorization', 'Bearer bad-token');
    expect(invalid.status).toBe(401);
  });

  it('rejects unsupported login and refresh body fields', async () => {
    const { app, authRuntime } = createTestApp();
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'rep@example.com', password: 'A secure passphrase 2026', role: 'Admin' });
    expect(login.status).toBe(400);
    expect(authRuntime.auth.login).not.toHaveBeenCalled();
    const refresh = await request(app).post('/api/v1/auth/refresh').send({ userId: 'attacker-id' });
    expect(refresh.status).toBe(400);
    expect(authRuntime.auth.refresh).not.toHaveBeenCalled();
  });
});
