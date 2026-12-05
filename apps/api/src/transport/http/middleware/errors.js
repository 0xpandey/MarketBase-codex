import { sendJson } from '../responses/sendJson.js';

export function notFoundHandler(_request, response) {
  return sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Route not found.' } });
}

export function errorHandler({ appLogger }) {
  return function handleError(error, _request, response, _next) {
    appLogger.error(
      {
        errorName: typeof error?.name === 'string' ? error.name : 'Error',
        errorType: typeof error?.type === 'string' ? error.type : undefined,
        requestId: response.getHeader('X-Request-Id'),
      },
      'Request failed',
    );
    if (response.headersSent) return;

    const isMalformedBody = error?.type === 'entity.parse.failed';
    if (isMalformedBody) {
      return sendJson(response, 400, {
        error: { code: 'INVALID_REQUEST', message: 'Request body could not be parsed.' },
      });
    }
    return sendJson(response, 500, {
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
    });
  };
}
