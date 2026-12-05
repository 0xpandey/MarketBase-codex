import express from 'express';
import { database } from '../infrastructure/database/connection.js';
import { logger } from '../infrastructure/logging/logger.js';
import { registerErrorHandlers, registerMiddleware } from './registerMiddleware.js';
import { registerRoutes } from './registerRoutes.js';

export function createApp({ databaseAdapter = database, appLogger = logger } = {}) {
  const app = express();
  app.disable('x-powered-by');
  registerMiddleware(app);
  registerRoutes(app, { databaseAdapter });
  registerErrorHandlers(app, { appLogger });
  return app;
}
