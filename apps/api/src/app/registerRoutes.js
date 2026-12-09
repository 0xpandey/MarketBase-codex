import { createHealthRouter } from '../transport/routes/health.routes.js';
import { createAuthRouter } from '../transport/routes/auth.routes.js';
import { createUsersRouter } from '../transport/routes/users.routes.js';
import { createAccountRecoveryRouter } from '../transport/routes/accountRecovery.routes.js';
import { createMfaRouter } from '../transport/routes/mfa.routes.js';
import { createCompaniesRouter } from '../transport/routes/companies.routes.js';
import { createCompaniesRuntime } from '../modules/companies/index.js';
import { createContactsRouter } from '../transport/routes/contacts.routes.js';
import { createContactsRuntime } from '../modules/contacts/index.js';
import { createLeadsRouter } from '../transport/routes/leads.routes.js';
import { createLeadsRuntime } from '../modules/leads/index.js';
import { createActivitiesRouter } from '../transport/routes/activities.routes.js';
import { createActivitiesRuntime } from '../modules/activities/index.js';

export function registerRoutes(app, { databaseAdapter, authRuntime, config }) {
  app.use('/api/v1/health', createHealthRouter({ databaseAdapter }));
  app.use('/api/v1/auth', createAuthRouter({ authRuntime, config }));
  app.use('/api/v1/auth', createAccountRecoveryRouter({ authRuntime }));
  app.use('/api/v1/auth', createMfaRouter({ authRuntime, config }));
  app.use('/api/v1/users', createUsersRouter({ authRuntime }));
  const companiesRuntime = createCompaniesRuntime({
    employeeDirectory: authRuntime.employeeDirectory,
  });
  let leadsRuntime;
  const contactsRuntime = createContactsRuntime({
    companiesRuntime,
    leadsRuntime: { hasLeadForContact: (...args) => leadsRuntime.hasLeadForContact(...args) },
  });
  leadsRuntime = createLeadsRuntime({
    companiesRuntime,
    contactsRuntime,
    employeeDirectory: authRuntime.employeeDirectory,
  });
  app.use('/api/v1', createContactsRouter({ authRuntime, contactsRuntime }));
  app.use('/api/v1/leads', createLeadsRouter({ authRuntime, leadsRuntime }));
  const activitiesRuntime = createActivitiesRuntime({
    companiesRuntime,
    contactsRuntime,
    leadsRuntime,
    employeeDirectory: authRuntime.employeeDirectory,
  });
  app.use('/api/v1', createActivitiesRouter({ authRuntime, activitiesRuntime }));
  app.use(
    '/api/v1/companies',
    createCompaniesRouter({
      authRuntime,
      companiesRuntime,
    }),
  );
}
