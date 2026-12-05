export function sendJson(response, statusCode, body) {
  return response.status(statusCode).json(body);
}
