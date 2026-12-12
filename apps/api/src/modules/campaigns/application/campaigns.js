const campaignRoles = ['Admin', 'Marketing Manager'];
const intentRank = { Low: 1, Medium: 2, High: 3 };
const id = (value) => String(value);

export class CampaignAccessError extends Error {
  constructor() {
    super('This action is not permitted.');
    this.name = 'CampaignAccessError';
  }
}
export class CampaignConflictError extends Error {
  constructor(message = 'Campaign has changed. Refresh and try again.') {
    super(message);
    this.name = 'CampaignConflictError';
  }
}
export class CampaignValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CampaignValidationError';
  }
}

export function createCampaignsService({
  campaigns,
  companiesRuntime,
  activitiesRuntime,
  withTransaction,
  clock = () => new Date(),
}) {
  function authorize(actor) {
    if (!campaignRoles.includes(actor.role)) throw new CampaignAccessError();
  }

  function companyQuery(criteria, page, limit) {
    const query = { page, limit, archiveStatus: 'active' };
    if (criteria.industry) query.industry = criteria.industry;
    if (criteria.companySize) query.size = criteria.companySize;
    if (criteria.location?.country) query.country = criteria.location.country;
    if (criteria.location?.state) query.state = criteria.location.state;
    if (criteria.location?.city) query.city = criteria.location.city;
    return query;
  }

  async function targetProjection(company, criteria, actor) {
    if (!company || company.archivedAt) return null;
    const intent = await activitiesRuntime.intentForCompany({ companyId: id(company._id), actor });
    if (criteria.minimumIntent) {
      if (!intent?.known || intentRank[intent.classification] < intentRank[criteria.minimumIntent])
        return null;
    }
    return {
      id: id(company._id),
      name: company.name,
      website: company.website ?? '',
      industry: company.industry ?? '',
      size: company.size ?? null,
      location: company.location ?? {},
      status: company.status,
      intent: intent ?? { known: false, score: null, classification: null, evidence: [] },
    };
  }

  async function accountProjection(account, criteria, actor) {
    const company = await companiesRuntime.detail({ companyId: id(account.companyId), actor });
    if (!company) return null;
    const target = await targetProjection(company, criteria, actor);
    return {
      id: id(account._id),
      company: {
        id: id(company._id),
        name: company.name,
        website: company.website ?? '',
        industry: company.industry ?? '',
        size: company.size ?? null,
        location: company.location ?? {},
      },
      status: account.status,
      revision: account.revision,
      removedAt: account.removedAt ?? null,
      reviewRequired: Boolean(!account.removedAt && !target),
    };
  }

  return Object.freeze({
    async dashboardSummary({ actor }) {
      authorize(actor);
      return campaigns.dashboardSummary();
    },
    async list({ actor, page = 1, limit = 20 }) {
      authorize(actor);
      const [items, total] = await Promise.all([
        campaigns.list({ skip: (page - 1) * limit, limit }),
        campaigns.count(),
      ]);
      return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
    },
    async create({ input, actor }) {
      authorize(actor);
      const createdAt = clock();
      return withTransaction(async (session) => {
        const campaign = await campaigns.create(
          {
            name: input.name.normalize('NFKC').trim().replace(/\s+/gu, ' '),
            description: input.description?.trim() ?? '',
            targetCriteria: input.targetCriteria ?? {},
            status: 'Draft',
            createdById: actor.userId,
            revision: 1,
          },
          session,
        );
        await campaigns.appendHistory(
          {
            campaignId: campaign._id,
            eventType: 'CREATED',
            performedById: actor.userId,
            createdAt,
          },
          session,
        );
        return campaign;
      });
    },
    async detail({ campaignId, actor, page = 1, limit = 20 }) {
      authorize(actor);
      const campaign = await campaigns.find(campaignId);
      if (!campaign) return null;
      const [accounts, total, history] = await Promise.all([
        campaigns.accounts({ campaignId, page, limit, includeRemoved: true }),
        campaigns.countAccounts({ campaignId, includeRemoved: true }),
        campaigns.history(campaignId),
      ]);
      const members = [];
      for (const account of accounts) {
        const projected = await accountProjection(account, campaign.targetCriteria, actor);
        if (projected) members.push(projected);
      }
      return {
        ...campaign,
        accounts: members,
        history,
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      };
    },
    async update({ campaignId, input, actor }) {
      authorize(actor);
      const current = await campaigns.find(campaignId);
      if (!current) return null;
      if (current.status !== 'Draft')
        throw new CampaignConflictError('Only Draft campaign configuration can be changed.');
      const changes = {};
      if (input.name !== undefined)
        changes.name = input.name.normalize('NFKC').trim().replace(/\s+/gu, ' ');
      if (input.description !== undefined) changes.description = input.description.trim();
      if (input.targetCriteria !== undefined) changes.targetCriteria = input.targetCriteria;
      const at = clock();
      return withTransaction(async (session) => {
        const campaign = await campaigns.updateDraft(
          { id: campaignId, revision: input.expectedRevision, changes },
          session,
        );
        if (!campaign) throw new CampaignConflictError();
        await campaigns.appendHistory(
          {
            campaignId,
            eventType: 'UPDATED',
            performedById: actor.userId,
            changedFields: Object.keys(changes),
            createdAt: at,
          },
          session,
        );
        return campaign;
      });
    },
    async previewTargets({ campaignId, actor, page = 1, limit = 20 }) {
      authorize(actor);
      const campaign = await campaigns.find(campaignId);
      if (!campaign) return null;
      const result = await companiesRuntime.list({
        query: companyQuery(campaign.targetCriteria ?? {}, page, limit),
        actor,
      });
      const items = [];
      for (const company of result.items) {
        const projected = await targetProjection(company, campaign.targetCriteria ?? {}, actor);
        if (projected) items.push(projected);
      }
      return {
        items,
        pagination: { ...result.pagination, returnedOnPage: items.length },
      };
    },
    async selectCompanies({ campaignId, companyIds, actor }) {
      authorize(actor);
      const campaign = await campaigns.find(campaignId);
      if (!campaign) return null;
      if (!['Draft', 'Active'].includes(campaign.status))
        throw new CampaignConflictError(
          'Completed campaigns must be reopened before changing members.',
        );
      const candidates = [];
      for (const companyId of companyIds) {
        const company = await companiesRuntime.detail({ companyId, actor });
        if (!company || company.archivedAt)
          throw new CampaignValidationError('A selected company is unavailable.');
        const target = await targetProjection(company, campaign.targetCriteria ?? {}, actor);
        if (!target)
          throw new CampaignValidationError(
            'Selected companies must meet the current target criteria.',
          );
        candidates.push(company);
      }
      const at = clock();
      return withTransaction(async (session) => {
        const activeCampaign = await campaigns.touchMembershipVersion(
          { id: campaignId, statuses: ['Draft', 'Active'] },
          session,
        );
        if (!activeCampaign) throw new CampaignConflictError();
        const items = [];
        for (const company of candidates) {
          const existing = await campaigns.findAccount(campaignId, company._id, session);
          let account;
          if (existing) {
            if (!existing.removedAt)
              throw new CampaignConflictError('The company is already selected for this campaign.');
            account = await campaigns.reselectAccount(
              { id: existing._id, revision: existing.revision },
              session,
            );
            if (!account) throw new CampaignConflictError();
          } else {
            account = await campaigns.createAccount(
              {
                campaignId,
                companyId: company._id,
                selectedById: actor.userId,
                status: 'Not Started',
                revision: 1,
              },
              session,
            );
          }
          await campaigns.appendAccountHistory(
            {
              campaignId,
              companyId: company._id,
              eventType: 'SELECTED',
              status: account.status,
              performedById: actor.userId,
              createdAt: at,
            },
            session,
          );
          items.push(account);
        }
        return items;
      });
    },
    async updateMemberStatus({ campaignId, companyId, input, actor }) {
      authorize(actor);
      const campaign = await campaigns.find(campaignId);
      if (!campaign) return null;
      if (campaign.status !== 'Active')
        throw new CampaignConflictError('Only active campaigns accept member status changes.');
      const at = clock();
      return withTransaction(async (session) => {
        const activeCampaign = await campaigns.touchMembershipVersion(
          { id: campaignId, statuses: ['Active'] },
          session,
        );
        if (!activeCampaign) throw new CampaignConflictError();
        const current = await campaigns.findAccount(campaignId, companyId, session);
        if (!current || current.removedAt) return null;
        const updated = await campaigns.updateAccountStatus(
          { id: current._id, revision: input.expectedRevision, status: input.status },
          session,
        );
        if (!updated)
          throw new CampaignConflictError('Campaign member has changed. Refresh and try again.');
        await campaigns.appendAccountHistory(
          {
            campaignId,
            companyId,
            eventType: 'STATUS_CHANGED',
            status: updated.status,
            performedById: actor.userId,
            createdAt: at,
          },
          session,
        );
        return updated;
      });
    },
    async removeMember({ campaignId, companyId, expectedRevision, actor }) {
      authorize(actor);
      const campaign = await campaigns.find(campaignId);
      if (!campaign) return null;
      if (!['Draft', 'Active'].includes(campaign.status))
        throw new CampaignConflictError(
          'Completed campaigns must be reopened before changing members.',
        );
      const at = clock();
      return withTransaction(async (session) => {
        const activeCampaign = await campaigns.touchMembershipVersion(
          { id: campaignId, statuses: ['Draft', 'Active'] },
          session,
        );
        if (!activeCampaign) throw new CampaignConflictError();
        const current = await campaigns.findAccount(campaignId, companyId, session);
        if (!current || current.removedAt) return null;
        const updated = await campaigns.removeAccount(
          { id: current._id, revision: expectedRevision, removedAt: at, removedById: actor.userId },
          session,
        );
        if (!updated)
          throw new CampaignConflictError('Campaign member has changed. Refresh and try again.');
        await campaigns.appendAccountHistory(
          {
            campaignId,
            companyId,
            eventType: 'REMOVED',
            status: updated.status,
            performedById: actor.userId,
            createdAt: at,
          },
          session,
        );
        return updated;
      });
    },
    async transition({ campaignId, input, action, actor }) {
      authorize(actor);
      if (action === 'reopen' && actor.role !== 'Admin') throw new CampaignAccessError();
      const current = await campaigns.find(campaignId);
      if (!current) return null;
      const expected = { activate: 'Draft', complete: 'Active', reopen: 'Completed' }[action];
      const next = { activate: 'Active', complete: 'Completed', reopen: 'Active' }[action];
      if (current.status !== expected)
        throw new CampaignConflictError(`Only ${expected} campaigns can be ${action}d.`);
      if (action === 'reopen' && !input.reason?.trim())
        throw new CampaignValidationError('A reason is required to reopen a completed campaign.');
      const at = clock();
      const fields =
        action === 'activate'
          ? { activatedAt: at }
          : action === 'complete'
            ? { completedAt: at }
            : {
                completedAt: null,
                reopenedAt: at,
                reopenedById: actor.userId,
                reopenReason: input.reason.trim(),
              };
      return withTransaction(async (session) => {
        const campaign = await campaigns.transition(
          { id: campaignId, revision: input.expectedRevision, status: next, fields },
          session,
        );
        if (!campaign) throw new CampaignConflictError();
        await campaigns.appendHistory(
          {
            campaignId,
            eventType: { activate: 'ACTIVATED', complete: 'COMPLETED', reopen: 'REOPENED' }[action],
            performedById: actor.userId,
            reason: action === 'reopen' ? input.reason.trim() : null,
            createdAt: at,
          },
          session,
        );
        return campaign;
      });
    },
  });
}
