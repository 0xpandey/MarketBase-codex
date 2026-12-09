import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';
import { createDemoEnquiriesService } from '../application/demoEnquiries.js';
import { createEnquiryPayloadEncryption } from './enquiryPayloadEncryption.js';
import { demoEnquiryRepository } from './demoEnquiry.repository.js';

export function createDemoEnquiriesRuntime({
  config,
  activitiesRuntime,
  companiesRuntime,
  contactsRuntime,
}) {
  return createDemoEnquiriesService({
    enquiries: demoEnquiryRepository,
    encryption: createEnquiryPayloadEncryption({
      keyring: config.MFA_ENCRYPTION_KEYRING,
      activeKeyId: config.MFA_ENCRYPTION_ACTIVE_KEY_ID,
    }),
    activitiesRuntime,
    companiesRuntime,
    contactsRuntime,
    withTransaction: withDatabaseTransaction,
  });
}
