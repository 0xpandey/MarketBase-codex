import { Router } from 'express';
import {
  MfaChallengeFailedError,
  MfaOperationDeniedError,
  MfaRateLimitExceededError,
  MfaVerificationFailedError,
} from '../../modules/identity/index.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import {
  CSRF_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  readCookie,
  setAuthCookies,
} from '../http/cookies.js';
import { sendJson } from '../http/responses/sendJson.js';

function genericAuthenticationFailure(response) {
  return sendJson(response, 401, {
    error: { code: 'AUTHENTICATION_FAILED', message: 'Authentication failed.' },
  });
}

function operationDenied(response) {
  return sendJson(response, 403, {
    error: { code: 'FORBIDDEN', message: 'This MFA operation is not permitted.' },
  });
}

function csrfFailure(response) {
  return sendJson(response, 403, {
    error: { code: 'CSRF_INVALID', message: 'The request could not be verified.' },
  });
}

function handleError(error, response, next) {
  if (
    error?.name === 'AuthenticationFailedError' ||
    error instanceof MfaChallengeFailedError ||
    error instanceof MfaVerificationFailedError
  ) {
    return genericAuthenticationFailure(response);
  }
  if (error instanceof MfaOperationDeniedError) return operationDenied(response);
  if (error instanceof MfaRateLimitExceededError) {
    response.setHeader('Retry-After', String(error.retryAfter));
    return sendJson(response, 429, {
      error: { code: 'RATE_LIMITED', message: 'Too many verification attempts. Try again later.' },
    });
  }
  if (error instanceof TypeError) {
    return sendJson(response, 400, {
      error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' },
    });
  }
  return next(error);
}

export function createMfaRouter({ authRuntime, config }) {
  const router = Router();
  const authenticate = createAccessTokenMiddleware({ auth: authRuntime.auth });
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    return next();
  });

  function requireCsrfWhenRefreshCookiePresent(request, response, next) {
    if (!readCookie(request, REFRESH_COOKIE_NAME)) return next();
    const csrfCookie = readCookie(request, CSRF_COOKIE_NAME);
    const csrfHeader = request.get('X-CSRF-Token');
    if (!authRuntime.csrfTokens.verifyCsrfToken(csrfCookie, csrfHeader))
      return csrfFailure(response);
    return next();
  }

  function authenticated(request, response, next) {
    return authenticate(request, response, next);
  }

  router.post(
    '/mfa/enrollment/start',
    requireCsrfWhenRefreshCookiePresent,
    async (request, response, next) => {
      try {
        const result = await authRuntime.mfa.beginAdminEnrollment({
          challengeToken: request.body?.challengeToken,
        });
        return sendJson(response, 200, { data: result });
      } catch (error) {
        return handleError(error, response, next);
      }
    },
  );

  router.post(
    '/mfa/enrollment/verify',
    requireCsrfWhenRefreshCookiePresent,
    async (request, response, next) => {
      try {
        const result = await authRuntime.auth.completeAdminMfaEnrollment({
          challengeToken: request.body?.challengeToken,
          code: request.body?.code,
          ip: request.ip,
        });
        setAuthCookies(response, result, config);
        return sendJson(response, 200, {
          data: {
            accessToken: result.accessToken,
            user: result.user,
            recoveryCodes: result.recoveryCodes,
          },
        });
      } catch (error) {
        return handleError(error, response, next);
      }
    },
  );

  router.post(
    '/mfa/verify',
    requireCsrfWhenRefreshCookiePresent,
    async (request, response, next) => {
      try {
        const result = await authRuntime.auth.completeMfaLogin({
          challengeToken: request.body?.challengeToken,
          code: request.body?.code,
          ip: request.ip,
        });
        setAuthCookies(response, result, config);
        return sendJson(response, 200, {
          data: { accessToken: result.accessToken, user: result.user },
        });
      } catch (error) {
        return handleError(error, response, next);
      }
    },
  );

  router.post(
    '/mfa/employee/enrollment/start',
    authenticated,
    requireCsrfWhenRefreshCookiePresent,
    async (request, response, next) => {
      try {
        const result = await authRuntime.mfa.beginEmployeeEnrollment({
          userId: request.auth.userId,
          password: request.body?.password,
          ip: request.ip,
        });
        return sendJson(response, 200, { data: result });
      } catch (error) {
        return handleError(error, response, next);
      }
    },
  );

  router.post(
    '/mfa/employee/enrollment/verify',
    authenticated,
    requireCsrfWhenRefreshCookiePresent,
    async (request, response, next) => {
      try {
        const result = await authRuntime.mfa.verifyEmployeeEnrollment({
          userId: request.auth.userId,
          code: request.body?.code,
          ip: request.ip,
        });
        return sendJson(response, 200, { data: result });
      } catch (error) {
        return handleError(error, response, next);
      }
    },
  );

  router.post(
    '/mfa/recovery-codes/regenerate',
    authenticated,
    requireCsrfWhenRefreshCookiePresent,
    async (request, response, next) => {
      try {
        const result = await authRuntime.mfa.regenerateRecoveryCodes({
          userId: request.auth.userId,
          password: request.body?.password,
          code: request.body?.code,
          ip: request.ip,
        });
        return sendJson(response, 200, { data: result });
      } catch (error) {
        return handleError(error, response, next);
      }
    },
  );

  router.post(
    '/mfa/disable',
    authenticated,
    requireCsrfWhenRefreshCookiePresent,
    async (request, response, next) => {
      try {
        const result = await authRuntime.mfa.disableEmployeeMfa({
          userId: request.auth.userId,
          password: request.body?.password,
          code: request.body?.code,
          ip: request.ip,
        });
        return sendJson(response, 200, { data: result });
      } catch (error) {
        return handleError(error, response, next);
      }
    },
  );

  return router;
}
