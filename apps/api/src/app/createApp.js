import express from 'express';
import { database } from '../infrastructure/database/connection.js';
import { logger } from '../infrastructure/logging/logger.js';
import { env } from '../config/env.js';
import { createIdentityRuntime } from '../modules/identity/index.js';
import { registerErrorHandlers, registerMiddleware } from './registerMiddleware.js';
import { registerRoutes } from './registerRoutes.js';

export function createApp({
  databaseAdapter = database,
  appLogger = logger,
  config = env,
  authRuntime = createIdentityRuntime({ config, logger: appLogger }),
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  registerMiddleware(app, { config });
  registerRoutes(app, { databaseAdapter, authRuntime, config });
  registerErrorHandlers(app, { appLogger });
  return app;
}
