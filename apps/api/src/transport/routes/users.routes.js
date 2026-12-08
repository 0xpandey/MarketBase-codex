import { Router } from 'express';
import {
  EmployeeEmailUnavailableError,
  IdentityAccessDeniedError,
  InvitationAlreadyPendingError,
  PasswordResetUnavailableError,
} from '../../modules/identity/index.js';
import { sendJson } from '../http/responses/sendJson.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { requireRole } from '../http/middleware/authorization.js';
import { validateBody } from '../http/middleware/requestValidation.js';
import { z } from 'zod';

const inviteBody = z
  .object({
    email: z.string(),
    role: z.enum(['Sales Manager', 'Sales Representative', 'Marketing Manager']),
  })
  .strict();
const emptyBody = z.object({}).strict();

function forbidden(response) {
  return sendJson(response, 403, {
    error: { code: 'FORBIDDEN', message: 'This action is not permitted.' },
  });
}

function invalidRequest(response, message) {
  return sendJson(response, 400, {
    error: { code: 'INVALID_REQUEST', message },
  });
}

function recordDenied(authRuntime, event) {
  void Promise.resolve(authRuntime.recordAdminActionDenied?.(event)).catch(() => {});
}

export function createUsersRouter({ authRuntime }) {
  const router = Router();
  const authenticate = createAccessTokenMiddleware({ auth: authRuntime.auth });

  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    return next();
  });

  function requireAdmin(action) {
    return (request, response, next) => {
      response.once('finish', () => {
        if (response.statusCode === 401) {
          recordDenied(authRuntime, { action });
        }
      });
      return authenticate(request, response, (error) => {
        if (error) return next(error);
        return requireRole('Admin', {
          onDenied: (identity) =>
            recordDenied(authRuntime, { actorId: identity.auth.userId, action }),
        })(request, response, next);
      });
    };
  }

  router.get('/', requireAdmin('employee.list'), async (_request, response, next) => {
    try {
      const employees = await authRuntime.employeeDirectory.listEmployees();
      return sendJson(response, 200, { data: { employees } });
    } catch (error) {
      return next(error);
    }
  });

  router.post(
    '/',
    requireAdmin('employee.invite'),
    validateBody(inviteBody),
    async (request, response, next) => {
      try {
        const result = await authRuntime.employeeCredentials.inviteEmployee({
          actor: request.auth,
          email: request.body?.email,
          role: request.body?.role,
        });
        return sendJson(response, 201, {
          data: {
            user: result.user,
            invitationToken: result.invitationToken,
            expiresAt: result.expiresAt,
          },
        });
      } catch (error) {
        if (error instanceof TypeError) return invalidRequest(response, error.message);
        if (error instanceof IdentityAccessDeniedError) return forbidden(response);
        if (error instanceof InvitationAlreadyPendingError) {
          return sendJson(response, 409, {
            error: { code: 'INVITATION_ALREADY_PENDING', message: error.message },
          });
        }
        if (error instanceof EmployeeEmailUnavailableError) {
          return sendJson(response, 409, {
            error: { code: 'EMPLOYEE_EMAIL_UNAVAILABLE', message: error.message },
          });
        }
        return next(error);
      }
    },
  );

  router.post(
    '/:userId/password-resets',
    requireAdmin('password_reset.initiate'),
    validateBody(emptyBody),
    async (request, response, next) => {
      try {
        const result = await authRuntime.employeeCredentials.initiatePasswordReset({
          actor: request.auth,
          userId: request.params.userId,
        });
        return sendJson(response, 201, {
          data: { resetToken: result.resetToken, expiresAt: result.expiresAt },
        });
      } catch (error) {
        if (error instanceof IdentityAccessDeniedError) return forbidden(response);
        if (error instanceof PasswordResetUnavailableError) {
          return sendJson(response, 404, {
            error: { code: 'PASSWORD_RESET_UNAVAILABLE', message: error.message },
          });
        }
        return next(error);
      }
    },
  );

  return router;
}
