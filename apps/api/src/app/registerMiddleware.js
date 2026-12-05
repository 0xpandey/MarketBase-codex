import express from 'express';
import { errorHandler, notFoundHandler } from '../transport/http/middleware/errors.js';
import { requestId } from '../transport/http/middleware/requestId.js';

export function registerMiddleware(app) {
  app.use(requestId);
  app.use(express.json({ limit: '100kb' }));
}

export function registerErrorHandlers(app, { appLogger }) {
  app.use(notFoundHandler);
  app.use(errorHandler({ appLogger }));
}
