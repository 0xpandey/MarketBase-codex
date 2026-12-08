import { createContactsService } from '../application/contacts.js';
import { contactRepository } from './contact.repository.js';
import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';
export function createContactsRuntime({ companiesRuntime, leadsRuntime }) {
  return createContactsService({
    contacts: contactRepository,
    companies: companiesRuntime,
    leads: leadsRuntime,
    withTransaction: withDatabaseTransaction,
  });
}
