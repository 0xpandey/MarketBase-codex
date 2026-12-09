import { describe, expect, it, vi } from 'vitest';
import {
  CampaignAccessError,
  CampaignConflictError,
  CampaignValidationError,
  createCampaignsService,
} from './campaigns.js';

const marketer = { userId: 'marketer-1', role: 'Marketing Manager' };
const admin = { userId: 'admin-1', role: 'Admin' };

function setup() {
  const campaignsMap = new Map();
  const accountsMap = new Map();
  const history = [];
  const accountHistory = [];
  const campaigns = {
    create: vi.fn(async (data) => {
      const value = { _id: 'campaign-1', revision: 1, ...data };
      campaignsMap.set(value._id, value);
      return value;
    }),
    find: vi.fn(async (id) => campaignsMap.get(id) ?? null),
    list: vi.fn(async () => [...campaignsMap.values()]),
    count: vi.fn(async () => campaignsMap.size),
    appendHistory: vi.fn(async (event) => history.push(event)),
    history: vi.fn(async () => history),
    accounts: vi.fn(async () => [...accountsMap.values()]),
    countAccounts: vi.fn(async () => accountsMap.size),
    findAccount: vi.fn(async (_campaignId, companyId) => accountsMap.get(companyId) ?? null),
    createAccount: vi.fn(async (data) => {
      const value = { _id: `member-${data.companyId}`, revision: 1, ...data, removedAt: null };
      accountsMap.set(data.companyId, value);
      return value;
    }),
    appendAccountHistory: vi.fn(async (event) => accountHistory.push(event)),
    updateDraft: vi.fn(async ({ id, revision, changes }) => {
      const current = campaignsMap.get(id);
      if (!current || current.revision !== revision) return null;
      const updated = { ...current, ...changes, revision: revision + 1 };
      campaignsMap.set(id, updated);
      return updated;
    }),
    transition: vi.fn(async ({ id, revision, status, fields }) => {
      const current = campaignsMap.get(id);
      if (!current || current.revision !== revision) return null;
      const updated = { ...current, ...fields, status, revision: revision + 1 };
      campaignsMap.set(id, updated);
      return updated;
    }),
    touchMembershipVersion: vi.fn(async ({ id, statuses }) => {
      const current = campaignsMap.get(id);
      if (!current || !statuses.includes(current.status)) return null;
      const updated = { ...current, revision: current.revision + 1 };
      campaignsMap.set(id, updated);
      return updated;
    }),
  };
  const company = {
    _id: 'company-1',
    name: 'North Star Jewellers',
    status: 'Prospect',
    archivedAt: null,
    industry: 'Jewellery Retail',
  };
  const companiesRuntime = {
    list: vi.fn(async () => ({
      items: [company],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    })),
    detail: vi.fn(async () => company),
  };
  const activitiesRuntime = {
    intentForCompany: vi.fn(async () => ({
      known: false,
      score: null,
      classification: null,
      evidence: [],
    })),
  };
  const service = createCampaignsService({
    campaigns,
    companiesRuntime,
    activitiesRuntime,
    withTransaction: (work) => work({ id: 'session' }),
    clock: () => new Date('2026-12-09T10:00:00.000Z'),
  });
  return {
    service,
    campaigns,
    campaignsMap,
    accountsMap,
    history,
    accountHistory,
    companiesRuntime,
    activitiesRuntime,
  };
}

describe('Campaigns', () => {
  it('previews targeting and keeps unknown buying intent separate from Low', async () => {
    const { service, activitiesRuntime } = setup();
    await service.create({
      input: { name: 'Surat retailers', targetCriteria: { minimumIntent: 'Low' } },
      actor: marketer,
    });
    const result = await service.previewTargets({ campaignId: 'campaign-1', actor: marketer });
    expect(result.items).toEqual([]);
    expect(activitiesRuntime.intentForCompany).toHaveBeenCalledWith({
      companyId: 'company-1',
      actor: marketer,
    });
    activitiesRuntime.intentForCompany.mockResolvedValue({
      known: true,
      score: 10,
      classification: 'Low',
      evidence: [{ type: 'Product page', points: 10 }],
    });
    await expect(
      service.previewTargets({ campaignId: 'campaign-1', actor: marketer }),
    ).resolves.toMatchObject({
      items: [{ id: 'company-1', intent: { known: true, classification: 'Low' } }],
    });
  });

  it('uses manual unique membership and appends a selection history event', async () => {
    const { service, campaigns, accountHistory } = setup();
    await service.create({ input: { name: 'Retail prospects' }, actor: marketer });
    const selected = await service.selectCompanies({
      campaignId: 'campaign-1',
      companyIds: ['company-1'],
      actor: marketer,
    });
    expect(selected[0]).toMatchObject({ status: 'Not Started', companyId: 'company-1' });
    expect(campaigns.createAccount).toHaveBeenCalledTimes(1);
    expect(accountHistory).toContainEqual(
      expect.objectContaining({ eventType: 'SELECTED', performedById: marketer.userId }),
    );
    await expect(
      service.selectCompanies({
        campaignId: 'campaign-1',
        companyIds: ['company-1'],
        actor: marketer,
      }),
    ).rejects.toBeInstanceOf(CampaignConflictError);
    expect(campaigns.createAccount).toHaveBeenCalledTimes(1);
  });

  it('rejects unauthorized membership changes and unavailable company selections', async () => {
    const { service, campaigns, companiesRuntime } = setup();
    await service.create({ input: { name: 'Retail prospects' }, actor: marketer });
    await expect(
      service.selectCompanies({
        campaignId: 'campaign-1',
        companyIds: ['company-1'],
        actor: { userId: 'rep-1', role: 'Sales Representative' },
      }),
    ).rejects.toBeInstanceOf(CampaignAccessError);

    companiesRuntime.detail.mockResolvedValueOnce(null);
    await expect(
      service.selectCompanies({
        campaignId: 'campaign-1',
        companyIds: ['inaccessible-company'],
        actor: marketer,
      }),
    ).rejects.toBeInstanceOf(CampaignValidationError);
    expect(campaigns.createAccount).not.toHaveBeenCalled();
  });

  it('restricts campaign access and requires Admin to reopen with an audit reason', async () => {
    const { service, campaignsMap } = setup();
    await expect(
      service.list({ actor: { userId: 'rep-1', role: 'Sales Representative' } }),
    ).rejects.toBeInstanceOf(CampaignAccessError);
    await service.create({ input: { name: 'Finished campaign' }, actor: marketer });
    campaignsMap.set('campaign-1', {
      ...campaignsMap.get('campaign-1'),
      status: 'Completed',
      revision: 2,
    });
    await expect(
      service.transition({
        campaignId: 'campaign-1',
        input: { expectedRevision: 2 },
        action: 'reopen',
        actor: marketer,
      }),
    ).rejects.toBeInstanceOf(CampaignAccessError);
    await expect(
      service.transition({
        campaignId: 'campaign-1',
        input: { expectedRevision: 2 },
        action: 'reopen',
        actor: admin,
      }),
    ).rejects.toBeInstanceOf(CampaignValidationError);
    await expect(
      service.transition({
        campaignId: 'campaign-1',
        input: { expectedRevision: 2, reason: 'Reviewed' },
        action: 'reopen',
        actor: admin,
      }),
    ).resolves.toMatchObject({ status: 'Active', reopenReason: 'Reviewed' });
  });
});
