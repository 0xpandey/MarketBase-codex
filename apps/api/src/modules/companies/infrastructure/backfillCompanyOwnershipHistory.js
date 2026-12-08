import { database } from '../../../infrastructure/database/connection.js';
import { createEmployeeDirectoryRuntime } from '../../identity/index.js';
import { createOwnershipHistoryBackfill } from '../application/ownershipHistoryBackfill.js';
import { companyRepository } from './company.repository.js';
import { Company } from './company.model.js';
import { CompanyOwnershipEvent } from './companyOwnershipEvent.model.js';
import { companyOwnershipEventRepository } from './companyOwnershipEvent.repository.js';

const apply = process.argv.includes('--apply');
const batchArgument = process.argv.find((argument) => argument.startsWith('--batch-size='));
const batchSize = batchArgument ? Number(batchArgument.split('=')[1]) : 200;
if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 1000) {
  throw new TypeError('--batch-size must be an integer from 1 to 1000.');
}

try {
  await database.connect(undefined, { autoIndex: apply, autoCreate: apply });
  if (apply) await Promise.all([Company.init(), CompanyOwnershipEvent.init()]);
  const backfill = createOwnershipHistoryBackfill({
    companies: companyRepository,
    ownershipEvents: companyOwnershipEventRepository,
    employeeDirectory: createEmployeeDirectoryRuntime(),
  });
  const result = await backfill.run({ dryRun: !apply, batchSize });
  console.log(JSON.stringify(result, null, 2));
  if (result.invalidReferences.length) process.exitCode = 1;
} finally {
  await database.disconnect();
}
