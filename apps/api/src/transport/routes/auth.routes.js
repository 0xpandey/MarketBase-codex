import { Router } from 'express';
import { sendJson } from '../http/responses/sendJson.js';
import { z } from 'zod';
import { validateBody } from '../http/middleware/requestValidation.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';

const loginBody = z.object({ email: z.string(), password: z.string() }).strict();
const emptyBody = z.object({}).strict();
import {
  CSRF_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  clearAuthCookies,
  readCookie,
  setAuthCookies,
  setCsrfCookie,
} from '../http/cookies.js';

function invalidCredentials(response) {
  return sendJson(response, 401, {
    error: { code: 'AUTHENTICATION_FAILED', message: 'Authentication failed.' },
  });
}

function csrfFailure(response) {
  return sendJson(response, 403, {
    error: { code: 'CSRF_INVALID', message: 'The request could not be verified.' },
  });
}

export function createAuthRouter({ authRuntime, config }) {
  if (!authRuntime.publicCredentialRateLimiter) {
    throw new TypeError('Public credential rate limiting is required.');
  }
  const router = Router();
  const { auth, csrfTokens, rateLimiter } = authRuntime;
  const authenticate = createAccessTokenMiddleware({ auth });
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    return next();
  });

  router.get('/csrf', (request, response) => {
    const existingToken = readCookie(request, CSRF_COOKIE_NAME);
    const csrfToken = authRuntime.csrfTokens.verifyCsrfToken(existingToken, existingToken)
      ? existingToken
      : authRuntime.csrfTokens.createCsrfToken();
    setCsrfCookie(response, csrfToken, config);
    return sendJson(response, 200, { data: { csrfToken } });
  });

  router.get('/me', authenticate, async (request, response, next) => {
    try {
      const user = await auth.getCurrentUser(request.auth);
      return sendJson(response, 200, { data: { user } });
    } catch (error) {
      if (error?.name === 'AuthenticationFailedError') return invalidCredentials(response);
      return next(error);
    }
  });

  function requireCsrfWhenCookieAuthenticated(request, response, next) {
    const refreshCookie = readCookie(request, REFRESH_COOKIE_NAME);
    if (!refreshCookie) return next();
    const csrfCookie = readCookie(request, CSRF_COOKIE_NAME);
    const csrfHeader = request.get('X-CSRF-Token');
    if (!csrfTokens.verifyCsrfToken(csrfCookie, csrfHeader)) return csrfFailure(response);
    return next();
  }

  function limitRefreshAttempts(request, response, next) {
    const ticket = authRuntime.publicCredentialRateLimiter.consume({
      ip: request.ip,
      token: readCookie(request, REFRESH_COOKIE_NAME),
    });
    if (!ticket.allowed) {
      void Promise.resolve(
        authRuntime.recordPublicCredentialRateLimit?.({
          requestId: response.getHeader('X-Request-Id'),
          dimension: ticket.dimension,
          operation: 'auth.refresh',
        }),
      ).catch(() => {});
      response.setHeader('Retry-After', String(ticket.retryAfter));
      return sendJson(response, 429, {
        error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' },
      });
    }
    response.locals.credentialRateLimitTicket = ticket;
    return next();
  }

  router.post('/login', validateBody(loginBody), async (request, response, next) => {
    const identifier = typeof request.body?.email === 'string' ? request.body.email : '';
    const ticket = rateLimiter.consume({ ip: request.ip, identifier });
    if (!ticket.allowed) {
      try {
        await authRuntime.recordRateLimit({
          identifier,
          requestId: response.getHeader('X-Request-Id'),
          dimension: ticket.dimension,
        });
      } catch {
        // A logging failure must not let a rejected login through.
      }
      response.setHeader('Retry-After', String(ticket.retryAfter));
      return sendJson(response, 429, {
        error: { code: 'RATE_LIMITED', message: 'Too many login attempts. Try again later.' },
      });
    }

    try {
      const result = await auth.login({ email: identifier, password: request.body?.password });
      ticket.release();
      if (result.mfaRequired) {
        return sendJson(response, 200, {
          data: {
            mfaRequired: true,
            challengeToken: result.challengeToken,
            purpose: result.purpose,
            expiresAt: result.expiresAt,
          },
        });
      }
      setAuthCookies(response, result, config);
      return sendJson(response, 200, {
        data: { accessToken: result.accessToken, user: result.user },
      });
    } catch (error) {
      if (error?.name === 'AuthenticationFailedError') return invalidCredentials(response);
      ticket.release();
      return next(error);
    }
  });

  router.post(
    '/refresh',
    validateBody(emptyBody),
    requireCsrfWhenCookieAuthenticated,
    limitRefreshAttempts,
    async (request, response, next) => {
      const refreshToken = readCookie(request, REFRESH_COOKIE_NAME);
      try {
        const result = await auth.refresh(refreshToken);
        response.locals.credentialRateLimitTicket.release();
        setAuthCookies(response, result, config);
        return sendJson(response, 200, { data: { accessToken: result.accessToken } });
      } catch (error) {
        if (error?.name === 'SessionRefreshFailedError') {
          clearAuthCookies(response, config);
          return invalidCredentials(response);
        }
        return next(error);
      }
    },
  );

  router.post(
    '/logout',
    validateBody(emptyBody),
    requireCsrfWhenCookieAuthenticated,
    async (request, response, next) => {
      try {
        await auth.logout(readCookie(request, REFRESH_COOKIE_NAME));
        clearAuthCookies(response, config);
        return response.status(204).end();
      } catch (error) {
        return next(error);
      }
    },
  );

  return router;
}
