import { createCompaniesService } from '../application/companies.js';
import { companyRepository } from './company.repository.js';
import { companyOwnershipEventRepository } from './companyOwnershipEvent.repository.js';
import { companyLifecycleEventRepository } from './companyLifecycleEvent.repository.js';
import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';

export function createCompaniesRuntime({ employeeDirectory, notifications, emitNotification }) {
  return createCompaniesService({
    companies: companyRepository,
    ownershipEvents: companyOwnershipEventRepository,
    lifecycleEvents: companyLifecycleEventRepository,
    employeeDirectory,
    notifications,
    emitNotification,
    withTransaction: withDatabaseTransaction,
  });
}
