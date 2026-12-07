import { createCompaniesService } from '../application/companies.js';
import { companyRepository } from './company.repository.js';

export function createCompaniesRuntime({ employeeDirectory }) {
  return createCompaniesService({ companies: companyRepository, employeeDirectory });
}
