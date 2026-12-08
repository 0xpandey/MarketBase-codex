import { createCompaniesService } from '../application/companies.js';
import { companyRepository } from './company.repository.js';
import { companyOwnershipEventRepository } from './companyOwnershipEvent.repository.js';
import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';

export function createCompaniesRuntime({ employeeDirectory }) {
  return createCompaniesService({
    companies: companyRepository,
    ownershipEvents: companyOwnershipEventRepository,
    employeeDirectory,
    withTransaction: withDatabaseTransaction,
  });
}
