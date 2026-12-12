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
import { createWebsiteRouter } from '../transport/routes/website.routes.js';
import { createDemoEnquiriesRouter } from '../transport/routes/demoEnquiries.routes.js';
import { createDemoEnquiriesRuntime } from '../modules/demoEnquiries/index.js';
import { createCampaignsRuntime } from '../modules/campaigns/index.js';
import { createCampaignsRouter } from '../transport/routes/campaigns.routes.js';
import { createMarketingService } from '../modules/marketing/index.js';
import { createMarketingRouter } from '../transport/routes/marketing.routes.js';
import { createBuyingIntentRouter } from '../transport/routes/buyingIntent.routes.js';
import { createTasksRouter } from '../transport/routes/tasks.routes.js';
import { createNotificationsRouter } from '../transport/routes/notifications.routes.js';
import { createTasksRuntime } from '../modules/tasks/index.js';
import { createNotificationsRuntime } from '../modules/notifications/index.js';
import { createDashboardService } from '../modules/analytics/index.js';
import { createAnalyticsRouter } from '../transport/routes/analytics.routes.js';
import { createPrivacyRuntime } from '../modules/privacy/index.js';

export function registerRoutes(app, { databaseAdapter, authRuntime, config }) {
  app.locals.authRuntime = authRuntime;
  app.locals.config = config;
  app.use('/api/v1/health', createHealthRouter({ databaseAdapter }));
  app.use('/api/v1/auth', createAuthRouter({ authRuntime, config }));
  app.use('/api/v1/auth', createAccountRecoveryRouter({ authRuntime }));
  app.use('/api/v1/auth', createMfaRouter({ authRuntime, config }));
  app.use('/api/v1/users', createUsersRouter({ authRuntime }));
  const notificationsRuntime = createNotificationsRuntime();
  const emitNotification = (userId, notification) =>
    app.locals.emitNotification?.(userId, notification);
  const companiesRuntime = createCompaniesRuntime({
    employeeDirectory: authRuntime.employeeDirectory,
    notifications: notificationsRuntime,
    emitNotification,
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
    notifications: notificationsRuntime,
    emitNotification,
  });
  app.use('/api/v1', createContactsRouter({ authRuntime, contactsRuntime }));
  app.use('/api/v1/leads', createLeadsRouter({ authRuntime, leadsRuntime }));
  const activitiesRuntime = createActivitiesRuntime({
    companiesRuntime,
    contactsRuntime,
    leadsRuntime,
    employeeDirectory: authRuntime.employeeDirectory,
  });
  const publicCollectionEnabled =
    config.PUBLIC_COLLECTION_ENABLED ?? config.NODE_ENV !== 'production';
  const demoEnquiriesRuntime = createDemoEnquiriesRuntime({
    config,
    activitiesRuntime,
    companiesRuntime,
    contactsRuntime,
  });
  const privacyRuntime = createPrivacyRuntime({ activitiesRuntime, demoEnquiriesRuntime });
  app.locals.privacyRuntime = privacyRuntime;
  app.use(
    '/api/v1/website',
    createWebsiteRouter({
      activitiesRuntime,
      privacyRuntime,
      collectionEnabled: publicCollectionEnabled,
    }),
  );
  app.use(
    '/api/v1/demo-enquiries',
    createDemoEnquiriesRouter({
      authRuntime,
      demoEnquiriesRuntime,
      collectionEnabled: publicCollectionEnabled,
    }),
  );
  const campaignsRuntime = createCampaignsRuntime({ companiesRuntime, activitiesRuntime });
  app.use('/api/v1/campaigns', createCampaignsRouter({ authRuntime, campaignsRuntime }));
  const tasksRuntime = createTasksRuntime({
    companiesRuntime,
    leadsRuntime,
    campaignsRuntime,
    employeeDirectory: authRuntime.employeeDirectory,
    notificationsRuntime,
    emitNotification,
  });
  app.locals.tasksRuntime = tasksRuntime;
  app.use('/api/v1', createTasksRouter({ authRuntime, tasksRuntime }));
  app.use('/api/v1', createNotificationsRouter({ authRuntime, notificationsRuntime }));
  app.use(
    '/api/v1/marketing',
    createMarketingRouter({
      authRuntime,
      marketingRuntime: createMarketingService({
        activitiesRuntime,
        companiesRuntime,
        contactsRuntime,
        enquiriesRuntime: demoEnquiriesRuntime,
      }),
    }),
  );
  app.use('/api/v1', createActivitiesRouter({ authRuntime, activitiesRuntime }));
  app.use(
    '/api/v1',
    createAnalyticsRouter({
      authRuntime,
      analyticsRuntime: createDashboardService({
        companies: companiesRuntime,
        contacts: contactsRuntime,
        leads: leadsRuntime,
        activities: activitiesRuntime,
        tasks: tasksRuntime,
        campaigns: campaignsRuntime,
        enquiries: demoEnquiriesRuntime,
        employeeDirectory: authRuntime.employeeDirectory,
      }),
    }),
  );
  app.use('/api/v1/companies', createBuyingIntentRouter({ authRuntime, activitiesRuntime }));
  app.use(
    '/api/v1/companies',
    createCompaniesRouter({
      authRuntime,
      companiesRuntime,
    }),
  );
}
