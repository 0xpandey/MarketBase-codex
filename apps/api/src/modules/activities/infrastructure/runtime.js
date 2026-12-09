import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';
import { createActivitiesService } from '../application/activities.js';
import { activityRepository } from './activity.repository.js';
import { createWebsiteEngagementService } from '../application/websiteEngagement.js';
import { hashVisitorIdentity } from './visitorIdentityHash.js';

export function createActivitiesRuntime({
  companiesRuntime,
  contactsRuntime,
  leadsRuntime,
  employeeDirectory,
}) {
  return Object.freeze({
    ...createActivitiesService({
      activities: activityRepository,
      companies: companiesRuntime,
      contacts: contactsRuntime,
      leads: leadsRuntime,
      employeeDirectory,
      withTransaction: withDatabaseTransaction,
    }),
    websiteEngagement: createWebsiteEngagementService({
      activities: activityRepository,
      hashIdentity: hashVisitorIdentity,
      withTransaction: withDatabaseTransaction,
    }),
  });
}
