import { Router } from 'express';
import { InvitationInvalidError, PasswordResetInvalidError } from '../../modules/identity/index.js';
import { sendJson } from '../http/responses/sendJson.js';
import { z } from 'zod';
import { validateBody } from '../http/middleware/requestValidation.js';

const completionBody = z.object({ token: z.string(), password: z.string() }).strict();

function invalidRequest(response, message) {
  return sendJson(response, 400, {
    error: { code: 'INVALID_REQUEST', message },
  });
}

export function createAccountRecoveryRouter({ authRuntime }) {
  if (!authRuntime.publicCredentialRateLimiter) {
    throw new TypeError('Public credential rate limiting is required.');
  }
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    return next();
  });

  function limitCredential(operation) {
    return (request, response, next) => {
      const ticket = authRuntime.publicCredentialRateLimiter.consume({
        ip: request.ip,
        token: request.body?.token,
      });
      if (!ticket.allowed) {
        void Promise.resolve(
          authRuntime.recordPublicCredentialRateLimit?.({
            requestId: response.getHeader('X-Request-Id'),
            dimension: ticket.dimension,
            operation,
          }),
        ).catch(() => {});
        response.setHeader('Retry-After', String(ticket.retryAfter));
        return sendJson(response, 429, {
          error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' },
        });
      }
      response.locals.credentialRateLimitTicket = ticket;
      return next();
    };
  }

  router.post(
    '/invitations/accept',
    validateBody(completionBody),
    limitCredential('invitation.accept'),
    async (request, response, next) => {
      try {
        const result = await authRuntime.employeeCredentials.acceptInvitation({
          token: request.body?.token,
          password: request.body?.password,
        });
        response.locals.credentialRateLimitTicket.release();
        return sendJson(response, 200, { data: result });
      } catch (error) {
        if (error instanceof TypeError) return invalidRequest(response, error.message);
        if (error instanceof InvitationInvalidError) {
          return sendJson(response, 400, {
            error: { code: 'INVITATION_INVALID', message: error.message },
          });
        }
        return next(error);
      }
    },
  );

  router.post(
    '/password-resets/complete',
    validateBody(completionBody),
    limitCredential('password_reset.complete'),
    async (request, response, next) => {
      try {
        const result = await authRuntime.employeeCredentials.completePasswordReset({
          token: request.body?.token,
          password: request.body?.password,
        });
        response.locals.credentialRateLimitTicket.release();
        return sendJson(response, 200, { data: result });
      } catch (error) {
        if (error instanceof TypeError) return invalidRequest(response, error.message);
        if (error instanceof PasswordResetInvalidError) {
          return sendJson(response, 400, {
            error: { code: 'PASSWORD_RESET_INVALID', message: error.message },
          });
        }
        return next(error);
      }
    },
  );

  return router;
}
