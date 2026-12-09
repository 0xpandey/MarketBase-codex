import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { registerMiddleware } from '../../app/registerMiddleware.js';
import { registerRoutes } from '../../app/registerRoutes.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { createPublicCredentialRateLimiter } from '../../modules/identity/application/publicCredentialRateLimiter.js';
import { createCredentialService } from '../../modules/identity/infrastructure/credential.service.js';

const config = {
  NODE_ENV: 'development',
  CORS_ALLOWED_ORIGINS: 'http://localhost:5173',
  MFA_ENCRYPTION_ACTIVE_KEY_ID: 'test-enquiry-key',
  MFA_ENCRYPTION_KEYRING: new Map([['test-enquiry-key', Buffer.alloc(32, 7)]]),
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
      getCurrentUser: vi.fn().mockResolvedValue({
        id: 'user-id',
        email: 'rep@example.com',
        role: 'Sales Representative',
      }),
    },
    csrfTokens: {
      createCsrfToken: vi.fn(() => 'new-signed-csrf-value'),
      verifyCsrfToken: vi.fn(
        (cookieToken, headerToken) =>
          typeof cookieToken === 'string' && cookieToken === headerToken,
      ),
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
  it.each(['Admin', 'Sales Manager', 'Sales Representative', 'Marketing Manager'])(
    'returns the authenticated %s identity from the identity service',
    async (role) => {
      const authRuntime = runtime({
        auth: {
          ...runtime().auth,
          authenticateAccessToken: vi.fn().mockResolvedValue({
            userId: 'user-id',
            sessionId: 'session-id',
            role,
          }),
          getCurrentUser: vi.fn().mockResolvedValue({
            id: 'user-id',
            email: 'current@example.com',
            role,
          }),
        },
      });
      const response = await request(createTestApp(authRuntime).app)
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer valid-access-token');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        data: { user: { id: 'user-id', email: 'current@example.com', role } },
      });
      expect(authRuntime.auth.authenticateAccessToken).toHaveBeenCalledWith('valid-access-token');
      expect(authRuntime.auth.getCurrentUser).toHaveBeenCalledWith({
        userId: 'user-id',
        sessionId: 'session-id',
        role,
      });
    },
  );

  it('requires a valid access token and rejects restricted or inactive sessions', async () => {
    const missingRuntime = runtime();
    const missing = await request(createTestApp(missingRuntime).app).get('/api/v1/auth/me');
    expect(missing.status).toBe(401);
    expect(missingRuntime.auth.getCurrentUser).not.toHaveBeenCalled();

    for (const reason of ['invalid', 'expired', 'revoked', 'deactivated', 'MFA challenge']) {
      const authRuntime = runtime({
        auth: {
          ...runtime().auth,
          authenticateAccessToken: vi.fn().mockRejectedValue({
            name: 'AuthenticationFailedError',
            reason,
          }),
        },
      });
      const response = await request(createTestApp(authRuntime).app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${reason.replaceAll(' ', '-')}`);
      expect(response.status, reason).toBe(401);
      expect(authRuntime.auth.getCurrentUser).not.toHaveBeenCalled();
    }
  });

  it('returns only approved identity fields and marks the response no-store', async () => {
    const { app } = createTestApp();
    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer valid-access-token');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(Object.keys(response.body.data.user).sort()).toEqual(['email', 'id', 'role']);
  });

  it('bootstraps a signed CSRF token and matching cookie without creating a session', async () => {
    const credentials = createCredentialService('a'.repeat(32));
    const authRuntime = runtime({
      csrfTokens: {
        createCsrfToken: vi.fn(() => credentials.createCsrfToken()),
        verifyCsrfToken: credentials.verifyCsrfToken,
      },
    });
    const { app } = createTestApp(authRuntime);
    const response = await request(app)
      .get('/api/v1/auth/csrf')
      .set('Origin', 'http://localhost:5173');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.body.data.csrfToken).toEqual(expect.any(String));
    expect(
      credentials.verifyCsrfToken(response.body.data.csrfToken, response.body.data.csrfToken),
    ).toBe(true);
    expect(response.headers['set-cookie']).toHaveLength(1);
    expect(response.headers['set-cookie'][0]).toContain(
      `marketpulse_csrf=${response.body.data.csrfToken}`,
    );
    expect(response.headers['set-cookie'][0]).toContain('Path=/api/v1/auth');
    expect(response.headers['set-cookie'][0]).toContain('Max-Age=604800');
    expect(response.headers['set-cookie'][0]).toContain('SameSite=Lax');
    expect(response.headers['set-cookie'][0]).not.toContain('HttpOnly');
    expect(response.headers['set-cookie'][0]).not.toContain('Secure');
    expect(response.body.data).not.toHaveProperty('accessToken');
    expect(response.body.data).not.toHaveProperty('refreshToken');
    expect(authRuntime.auth.login).not.toHaveBeenCalled();
    expect(authRuntime.auth.refresh).not.toHaveBeenCalled();
  });

  it.each([
    ['malformed', 'not-a-token'],
    ['invalid signature', `${'a'.repeat(43)}.${'b'.repeat(43)}`],
  ])('replaces a %s CSRF cookie', async (_description, cookie) => {
    const credentials = createCredentialService('b'.repeat(32));
    const authRuntime = runtime({
      csrfTokens: {
        createCsrfToken: vi.fn(() => credentials.createCsrfToken()),
        verifyCsrfToken: credentials.verifyCsrfToken,
      },
    });
    const response = await request(createTestApp(authRuntime).app)
      .get('/api/v1/auth/csrf')
      .set('Cookie', `marketpulse_csrf=${cookie}`);

    expect(response.status).toBe(200);
    expect(response.body.data.csrfToken).not.toBe(cookie);
    expect(
      credentials.verifyCsrfToken(response.body.data.csrfToken, response.body.data.csrfToken),
    ).toBe(true);
  });

  it('reuses a valid CSRF cookie and keeps concurrent bootstraps on that token', async () => {
    const credentials = createCredentialService('c'.repeat(32));
    const token = credentials.createCsrfToken();
    const authRuntime = runtime({
      csrfTokens: {
        createCsrfToken: vi.fn(() => credentials.createCsrfToken()),
        verifyCsrfToken: credentials.verifyCsrfToken,
      },
    });
    const app = createTestApp(authRuntime).app;
    const headers = { Cookie: `marketpulse_csrf=${token}` };
    const [first, second] = await Promise.all([
      request(app).get('/api/v1/auth/csrf').set(headers),
      request(app).get('/api/v1/auth/csrf').set(headers),
    ]);

    expect(first.body.data.csrfToken).toBe(token);
    expect(second.body.data.csrfToken).toBe(token);
    expect(first.headers['set-cookie'][0]).toContain(`marketpulse_csrf=${token}`);
    expect(second.headers['set-cookie'][0]).toContain(`marketpulse_csrf=${token}`);
    expect(authRuntime.csrfTokens.createCsrfToken).not.toHaveBeenCalled();
  });

  it('requires frontend Web Locks coordination for concurrent first-time bootstraps', async () => {
    const credentials = createCredentialService('d'.repeat(32));
    const authRuntime = runtime({
      csrfTokens: {
        createCsrfToken: vi.fn(() => credentials.createCsrfToken()),
        verifyCsrfToken: credentials.verifyCsrfToken,
      },
    });
    const app = createTestApp(authRuntime).app;
    const [first, second] = await Promise.all([
      request(app).get('/api/v1/auth/csrf'),
      request(app).get('/api/v1/auth/csrf'),
    ]);

    expect(first.body.data.csrfToken).not.toBe(second.body.data.csrfToken);
    expect(authRuntime.csrfTokens.createCsrfToken).toHaveBeenCalledTimes(2);
  });

  it('replaces an expired browser cookie when it is no longer sent', async () => {
    const authRuntime = runtime();
    const response = await request(createTestApp(authRuntime).app).get('/api/v1/auth/csrf');

    expect(response.status).toBe(200);
    expect(response.body.data.csrfToken).toBe('new-signed-csrf-value');
    expect(authRuntime.csrfTokens.createCsrfToken).toHaveBeenCalledOnce();
  });

  it('keeps bootstrap inside strict credentialed CORS and sends production cookie attributes', async () => {
    const productionConfig = {
      ...config,
      NODE_ENV: 'production',
      CORS_ALLOWED_ORIGINS: 'https://marketpulse.example',
    };
    const app = createTestApp(runtime(), productionConfig).app;
    const allowed = await request(app)
      .get('/api/v1/auth/csrf')
      .set('Origin', 'https://marketpulse.example');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['set-cookie'][0]).toContain('Secure');
    expect(allowed.headers['set-cookie'][0]).toContain('SameSite=Lax');

    const denied = await request(app)
      .get('/api/v1/auth/csrf')
      .set('Origin', 'https://attacker.example');
    expect(denied.status).toBe(403);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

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
