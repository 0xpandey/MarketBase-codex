import { randomUUID } from 'node:crypto';

export function requestId(_request, response, next) {
  const id = randomUUID();
  response.setHeader('X-Request-Id', id);
  next();
}
