import { createHealthRouter } from '../transport/routes/health.routes.js';
import { createAuthRouter } from '../transport/routes/auth.routes.js';
import { createUsersRouter } from '../transport/routes/users.routes.js';
import { createAccountRecoveryRouter } from '../transport/routes/accountRecovery.routes.js';
import { createMfaRouter } from '../transport/routes/mfa.routes.js';
import { createCompaniesRouter } from '../transport/routes/companies.routes.js';
import { createCompaniesRuntime } from '../modules/companies/index.js';

export function registerRoutes(app, { databaseAdapter, authRuntime, config }) {
  app.use('/api/v1/health', createHealthRouter({ databaseAdapter }));
  app.use('/api/v1/auth', createAuthRouter({ authRuntime, config }));
  app.use('/api/v1/auth', createAccountRecoveryRouter({ authRuntime }));
  app.use('/api/v1/auth', createMfaRouter({ authRuntime, config }));
  app.use('/api/v1/users', createUsersRouter({ authRuntime }));
  app.use(
    '/api/v1/companies',
    createCompaniesRouter({
      authRuntime,
      companiesRuntime: createCompaniesRuntime({
        employeeDirectory: authRuntime.employeeDirectory,
      }),
    }),
  );
}
