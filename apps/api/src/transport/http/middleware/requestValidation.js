import { sendJson } from '../responses/sendJson.js';

export function validateBody(schema) {
  return (request, response, next) => {
    const parsed = schema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendJson(response, 400, {
        error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' },
      });
    }
    request.body = parsed.data;
    return next();
  };
}
