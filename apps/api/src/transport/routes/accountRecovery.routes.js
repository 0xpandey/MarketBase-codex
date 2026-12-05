import { Router } from 'express';
import { InvitationInvalidError, PasswordResetInvalidError } from '../../modules/identity/index.js';
import { sendJson } from '../http/responses/sendJson.js';

function invalidRequest(response, message) {
  return sendJson(response, 400, {
    error: { code: 'INVALID_REQUEST', message },
  });
}

export function createAccountRecoveryRouter({ authRuntime }) {
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    return next();
  });

  router.post('/invitations/accept', async (request, response, next) => {
    try {
      const result = await authRuntime.employeeCredentials.acceptInvitation({
        token: request.body?.token,
        password: request.body?.password,
      });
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
  });

  router.post('/password-resets/complete', async (request, response, next) => {
    try {
      const result = await authRuntime.employeeCredentials.completePasswordReset({
        token: request.body?.token,
        password: request.body?.password,
      });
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
  });

  return router;
}
