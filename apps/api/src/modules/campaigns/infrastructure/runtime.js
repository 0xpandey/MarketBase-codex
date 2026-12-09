import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';
import { createCampaignsService } from '../application/campaigns.js';
import { campaignRepository } from './campaign.repository.js';

export function createCampaignsRuntime({ companiesRuntime, activitiesRuntime }) {
  return createCampaignsService({
    campaigns: campaignRepository,
    companiesRuntime,
    activitiesRuntime,
    withTransaction: withDatabaseTransaction,
  });
}
