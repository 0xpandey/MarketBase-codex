const stages = ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Converted', 'Lost'];
const salesManagers = ['Admin', 'Sales Manager'];
export class LeadVersionConflictError extends Error {
  constructor() {
    super('Lead has changed. Refresh the record and try again.');
  }
}
export function createLeadsService({
  leads,
  companies,
  contacts,
  employeeDirectory,
  withTransaction = (work) => work(null),
}) {
  const canSee = (lead, actor) =>
    actor.role !== 'Marketing Manager' &&
    (actor.role !== 'Sales Representative' || String(lead.assignedRepId) === String(actor.userId));
  async function related(companyId, contactId, actor) {
    const company = await companies.getAccessibleCompany({ companyId, actor });
    const contact = await contacts.detail({ contactId, actor });
    return company &&
      !company.archivedAt &&
      contact &&
      !contact.archivedAt &&
      String(contact.companyId) === String(companyId)
      ? { company, contact }
      : null;
  }
  async function readable(leadId, actor) {
    const lead = await leads.find(leadId);
    return lead && canSee(lead, actor) ? lead : null;
  }
  return Object.freeze({
    async list({ query, actor }) {
      if (actor.role === 'Marketing Manager') throw new TypeError('This action is not permitted.');
      const filter = actor.role === 'Sales Representative' ? { assignedRepId: actor.userId } : {};
      if (query.assignedRepId) {
        if (!salesManagers.includes(actor.role))
          throw new TypeError('This action is not permitted.');
        filter.assignedRepId = query.assignedRepId;
      }
      if (query.companyId) {
        const company = await companies.getAccessibleCompany({ companyId: query.companyId, actor });
        if (!company)
          return {
            items: [],
            pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 0 },
          };
        filter.companyId = query.companyId;
      }
      if (query.stage) filter.stage = query.stage;
      const regex = query.search
        ? new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'iu')
        : null;
      const [items, total] = await Promise.all([
        leads.list(
          filter,
          regex,
          { [query.sortBy]: query.sortOrder === 'asc' ? 1 : -1, _id: 1 },
          (query.page - 1) * query.limit,
          query.limit,
        ),
        leads.count(filter, regex),
      ]);
      return {
        items,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit),
        },
      };
    },
    async create({ input, actor }) {
      if (actor.role === 'Marketing Manager') throw new TypeError('This action is not permitted.');
      const association = await related(input.companyId, input.primaryContactId, actor);
      if (!association) return null;
      if (input.assignedRepId && !salesManagers.includes(actor.role))
        throw new TypeError('This action is not permitted.');
      const assignedRepId = input.assignedRepId ?? association.company.assignedRepId;
      if (!(await employeeDirectory.isActiveSalesRepresentative(assignedRepId)))
        throw new TypeError('Invalid representative.');
      return withTransaction(async (session) => {
        const associationRecorded = await contacts.registerLeadAssociation({
          contactId: input.primaryContactId,
          companyId: input.companyId,
          expectedRevision: association.contact.revision,
          session,
        });
        if (!associationRecorded) throw new LeadVersionConflictError();
        const duplicates = await leads.duplicates(input.companyId, input.primaryContactId, session);
        const lead = await leads.create(
          {
            ...input,
            stage: input.stage ?? 'New',
            assignedRepId,
            duplicateReview: duplicates.length > 0,
          },
          session,
        );
        return { lead, duplicates };
      });
    },
    async detail({ leadId, actor }) {
      const lead = await readable(leadId, actor);
      return lead ? { ...lead, history: await leads.history(leadId) } : null;
    },
    async listAccessibleLeadIds({ actor }) {
      if (actor.role !== 'Sales Representative') return [];
      return (await leads.idsForRepresentative(actor.userId)).map(String);
    },
    async update({ leadId, input, actor }) {
      const current = await readable(leadId, actor);
      if (!current) return null;
      if (Object.hasOwn(input, 'assignedRepId'))
        throw new TypeError('Use the reassignment operation to change lead ownership.');
      if (current.stage === 'Converted' || current.stage === 'Lost')
        throw new TypeError('This lead is in a terminal stage.');
      if (input.companyId || input.primaryContactId) {
        const companyId = input.companyId ?? String(current.companyId);
        const contactId = input.primaryContactId ?? String(current.primaryContactId);
        if (!(await related(companyId, contactId, actor)))
          throw new TypeError('Company and Contact must be accessible and related.');
      }
      if (input.assignedRepId && !salesManagers.includes(actor.role))
        throw new TypeError('This action is not permitted.');
      const changes = { ...input };
      delete changes.expectedRevision;
      const result = await leads.update(leadId, input.expectedRevision, changes);
      if (!result) throw new LeadVersionConflictError();
      return result;
    },
    async transition({ leadId, stage, expectedRevision, reason, actor }) {
      if (!stages.includes(stage) || !reason?.trim())
        throw new TypeError('Invalid stage transition.');
      const current = await readable(leadId, actor);
      if (!current) return null;
      if (current.stage === 'Converted' || current.stage === 'Lost')
        throw new TypeError('This lead is in a terminal stage.');
      return withTransaction(async (session) => {
        const updated = await leads.transition(leadId, expectedRevision, stage, session);
        if (!updated) throw new LeadVersionConflictError();
        await leads.appendHistory(
          {
            leadId,
            eventType: 'STAGE_CHANGED',
            previousValue: current.stage,
            newValue: stage,
            performedById: actor.userId,
            reason: reason.trim(),
            createdAt: new Date(),
          },
          session,
        );
        return updated;
      });
    },
    async reassign({ leadId, assignedRepId, expectedRevision, reason, actor }) {
      if (
        !salesManagers.includes(actor.role) ||
        !reason?.trim() ||
        !(await employeeDirectory.isActiveSalesRepresentative(assignedRepId))
      )
        throw new TypeError('Reassignment is not permitted.');
      const current = await readable(leadId, actor);
      if (!current) return null;
      if (String(current.assignedRepId) === String(assignedRepId))
        throw new TypeError('Lead already has this representative.');
      return withTransaction(async (session) => {
        const updated = await leads.reassign(leadId, expectedRevision, assignedRepId, session);
        if (!updated) throw new LeadVersionConflictError();
        await leads.appendHistory(
          {
            leadId,
            eventType: 'REASSIGNED',
            previousValue: String(current.assignedRepId),
            newValue: String(assignedRepId),
            performedById: actor.userId,
            reason: reason.trim(),
            createdAt: new Date(),
          },
          session,
        );
        return updated;
      });
    },
    hasLeadForContact: (contactId, session) => leads.hasContact(contactId, session),
    async forCompany({ companyId, actor }) {
      const result = await this.list({
        query: {
          page: 1,
          limit: 100,
          companyId,
          stage: undefined,
          assignedRepId: undefined,
          search: undefined,
          sortBy: 'createdAt',
          sortOrder: 'desc',
        },
        actor,
      });
      return result?.items ?? [];
    },
  });
}
