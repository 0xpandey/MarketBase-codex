import { createLeadsService } from '../application/leads.js';
import { leadRepository } from './lead.repository.js';
import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';
export function createLeadsRuntime({
  companiesRuntime,
  contactsRuntime,
  employeeDirectory,
  notifications,
  emitNotification,
}) {
  return createLeadsService({
    leads: leadRepository,
    companies: companiesRuntime,
    contacts: contactsRuntime,
    employeeDirectory,
    notifications,
    emitNotification,
    withTransaction: withDatabaseTransaction,
  });
}
