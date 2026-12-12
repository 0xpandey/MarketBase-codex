import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';
import { createActivitiesService } from '../application/activities.js';
import { activityRepository } from './activity.repository.js';
import { createWebsiteEngagementService } from '../application/websiteEngagement.js';
import { hashVisitorIdentity } from './visitorIdentityHash.js';
import { createVisitorConsentService } from '../application/visitorConsent.js';

export function createActivitiesRuntime({
  companiesRuntime,
  contactsRuntime,
  leadsRuntime,
  employeeDirectory,
}) {
  const visitorConsent = createVisitorConsentService({
    repository: activityRepository,
    hashIdentity: hashVisitorIdentity,
    withTransaction: withDatabaseTransaction,
  });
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
      visitorConsent,
      hashIdentity: hashVisitorIdentity,
      withTransaction: withDatabaseTransaction,
    }),
    recordTrackingConsent: visitorConsent.grant,
    withdrawTrackingConsent: visitorConsent.withdraw,
    deleteVisitorWebsiteEvents: ({ visitorKeyHash, session }) =>
      activityRepository.deleteVisitorWebsiteEvents({ visitorKeyHash, session }),
    deleteExpiredWebsiteEvents: ({ cutoff, session }) =>
      activityRepository.deleteExpiredWebsiteEvents({ cutoff, session }),
  });
}
