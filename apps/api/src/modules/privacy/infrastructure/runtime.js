import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';
import { createPrivacyService } from '../application/privacy.js';
import { deletionAuditRepository } from './deletionAudit.repository.js';

export function createPrivacyRuntime({ activitiesRuntime, demoEnquiriesRuntime }) {
  return createPrivacyService({
    activities: activitiesRuntime,
    enquiries: demoEnquiriesRuntime,
    deletionAudit: deletionAuditRepository,
    withTransaction: withDatabaseTransaction,
  });
}
