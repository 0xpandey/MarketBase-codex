import { createHealthRouter } from '../transport/routes/health.routes.js';
import { createAuthRouter } from '../transport/routes/auth.routes.js';

export function registerRoutes(app, { databaseAdapter, authRuntime, config }) {
  app.use('/api/v1/health', createHealthRouter({ databaseAdapter }));
  app.use('/api/v1/auth', createAuthRouter({ authRuntime, config }));
}
