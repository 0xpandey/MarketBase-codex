import { createHealthRouter } from '../transport/routes/health.routes.js';

export function registerRoutes(app, { databaseAdapter }) {
  app.use('/api/v1/health', createHealthRouter({ databaseAdapter }));
}
