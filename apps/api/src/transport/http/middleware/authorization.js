import { sendJson } from '../responses/sendJson.js';

export function requireRole(role, { onDenied } = {}) {
  return (request, response, next) => {
    if (!request.auth?.userId || !request.auth?.role) {
      return sendJson(response, 401, {
        error: { code: 'AUTHENTICATION_FAILED', message: 'Authentication is required.' },
      });
    }
    if (request.auth.role !== role) {
      onDenied?.(request);
      return sendJson(response, 403, {
        error: { code: 'FORBIDDEN', message: 'This action is not permitted.' },
      });
    }
    return next();
  };
}
