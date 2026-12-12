import { sendJson } from '../responses/sendJson.js';

const DEFAULT_LOCAL_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
];

export function createCorsMiddleware({ config }) {
  const allowedOrigins = new Set(
    config.CORS_ALLOWED_ORIGINS
      ? config.CORS_ALLOWED_ORIGINS.split(',').map((origin) => origin.trim())
      : config.NODE_ENV === 'production'
        ? []
        : DEFAULT_LOCAL_ORIGINS,
  );

  return function corsMiddleware(request, response, next) {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (config.NODE_ENV === 'production')
      response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    response.vary('Origin');
    const origin = request.get('Origin');
    if (!origin) return next();
    if (!allowedOrigins.has(origin)) {
      return sendJson(response, 403, {
        error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Request origin is not allowed.' },
      });
    }
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Access-Control-Allow-Credentials', 'true');
    if (request.method === 'OPTIONS') {
      response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      response.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,X-CSRF-Token');
      return response.status(204).end();
    }
    return next();
  };
}
