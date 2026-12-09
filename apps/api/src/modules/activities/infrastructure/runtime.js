import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';
import { createActivitiesService } from '../application/activities.js';
import { activityRepository } from './activity.repository.js';

export function createActivitiesRuntime({
  companiesRuntime,
  contactsRuntime,
  leadsRuntime,
  employeeDirectory,
}) {
  return createActivitiesService({
    activities: activityRepository,
    companies: companiesRuntime,
    contacts: contactsRuntime,
    leads: leadsRuntime,
    employeeDirectory,
    withTransaction: withDatabaseTransaction,
  });
}
