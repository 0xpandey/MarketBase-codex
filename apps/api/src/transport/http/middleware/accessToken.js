import { sendJson } from '../responses/sendJson.js';

function unauthorized(response) {
  return sendJson(response, 401, {
    error: { code: 'UNAUTHENTICATED', message: 'Authentication is required.' },
  });
}

export function createAccessTokenMiddleware({ auth }) {
  return async function authenticate(request, response, next) {
    const authorization = request.get('Authorization');
    const match = typeof authorization === 'string' && authorization.match(/^Bearer ([^\s]+)$/u);
    if (!match) return unauthorized(response);
    try {
      request.auth = await auth.authenticateAccessToken(match[1]);
      return next();
    } catch (error) {
      if (['InvalidAccessTokenError', 'AuthenticationFailedError'].includes(error?.name)) {
        return unauthorized(response);
      }
      return next(error);
    }
  };
}
