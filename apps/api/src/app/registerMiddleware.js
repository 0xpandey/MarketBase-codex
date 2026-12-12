import express from 'express';
import { errorHandler, notFoundHandler } from '../transport/http/middleware/errors.js';
import { requestId } from '../transport/http/middleware/requestId.js';
import { createCorsMiddleware } from '../transport/http/middleware/cors.js';

export function registerMiddleware(app, { config }) {
  if (Number.isInteger(config.TRUST_PROXY_HOPS) && config.TRUST_PROXY_HOPS > 0)
    app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.use(requestId);
  app.use(createCorsMiddleware({ config }));
  app.use(express.json({ limit: '100kb' }));
}

export function registerErrorHandlers(app, { appLogger }) {
  app.use(notFoundHandler);
  app.use(errorHandler({ appLogger }));
}
