import { deriveBuyingIntent } from './websiteEngagement.js';

const managerRoles = ['Admin', 'Sales Manager'];
export class ActivityVersionConflictError extends Error {
  constructor() {
    super('Activity has changed. Refresh the record and try again.');
  }
}
export class ActivityLifecycleConflictError extends Error {
  constructor() {
    super('Only a pending manual activity can be changed.');
  }
}
export class ActivityAccessDeniedError extends Error {
  constructor() {
    super('This action is not permitted.');
  }
}
export class ActivityValidationError extends Error {
  constructor(message) {
    super(message);
  }
}

export function createActivitiesService({
  activities,
  companies,
  contacts,
  leads,
  employeeDirectory,
  withTransaction = (work) => work(null),
  clock = () => new Date(),
}) {
  async function associated({ companyId, contactId, leadId, actor, allowArchivedCompany = false }) {
    const company = await companies.getAccessibleCompany({ companyId, actor });
    if (!company || (company.archivedAt && !allowArchivedCompany)) return null;
    if (contactId) {
      const contact = await contacts.detail({ contactId, actor });
      if (!contact || contact.archivedAt || String(contact.companyId) !== String(companyId))
        return null;
    }
    if (leadId) {
      const lead = await leads.detail({ leadId, actor });
      if (!lead || String(lead.companyId) !== String(companyId)) return null;
    }
    return company;
  }
  async function visible(activity, actor) {
    if (!activity || activity.source !== 'Manual' || actor.role === 'Marketing Manager')
      return null;
    const company = await companies.getAccessibleCompany({ companyId: activity.companyId, actor });
    if (!company) return null;
    if (activity.contactId) {
      const contact = await contacts.detail({ contactId: activity.contactId, actor });
      if (!contact || String(contact.companyId) !== String(activity.companyId)) return null;
    }
    if (activity.leadId) {
      const lead = await leads.detail({ leadId: activity.leadId, actor });
      if (!lead || String(lead.companyId) !== String(activity.companyId)) return null;
    }
    return activity;
  }
  async function readableActivity(activityId, actor) {
    const activity = await activities.find(activityId);
    return visible(activity, actor);
  }
  async function list({ query, actor }) {
    if (actor.role === 'Marketing Manager') throw new ActivityAccessDeniedError();
    const filter = { source: 'Manual' };
    if (actor.role === 'Sales Representative') {
      const companyIds = await companies.listAccessibleCompanyIds({ actor });
      const leadIds = await leads.listAccessibleLeadIds({ actor });
      filter.companyId = { $in: companyIds };
      filter.$or = [{ leadId: null }, { leadId: { $in: leadIds } }];
    }
    for (const field of ['companyId', 'contactId', 'leadId', 'type', 'status']) {
      if (query[field]) filter[field] = query[field];
    }
    if (query.bucket === 'upcoming')
      Object.assign(filter, { status: 'Pending', dueAt: { $gte: clock() } });
    if (query.bucket === 'overdue')
      Object.assign(filter, { status: 'Pending', dueAt: { $lt: clock() } });
    if (query.bucket === 'completed') filter.status = 'Completed';
    if (query.bucket === 'cancelled') filter.status = 'Cancelled';
    if (
      query.companyId &&
      !(await associated({ companyId: query.companyId, actor, allowArchivedCompany: true }))
    ) {
      return {
        items: [],
        pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 0 },
      };
    }
    if (query.contactId) {
      const contact = await contacts.detail({ contactId: query.contactId, actor });
      if (!contact)
        return {
          items: [],
          pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 0 },
        };
    }
    if (query.leadId && !(await leads.detail({ leadId: query.leadId, actor }))) {
      return {
        items: [],
        pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 0 },
      };
    }
    const regex = query.search
      ? new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'iu')
      : null;
    const sort = { [query.sortBy]: query.sortOrder === 'asc' ? 1 : -1, _id: -1 };
    const [items, total] = await Promise.all([
      activities.list(filter, regex, sort, (query.page - 1) * query.limit, query.limit),
      activities.count(filter, regex),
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
  }
  return Object.freeze({
    list,
    async dashboardData({ actor, from, to, now = clock() }) {
      if (
        !['Admin', 'Sales Manager', 'Sales Representative', 'Marketing Manager'].includes(
          actor.role,
        )
      )
        throw new ActivityAccessDeniedError();
      const companyIds = await companies.dashboardCompanyIds({ actor });
      const intent = await activities.intentOverview(companyIds);
      const knownCompanies = Object.values(intent.byClassification).reduce(
        (sum, count) => sum + count,
        0,
      );
      const highIntent = [];
      for (const item of intent.items
        .filter((entry) => entry.classification === 'High')
        .slice(0, 5)) {
        const company = await companies.detail({ companyId: item.companyId, actor });
        const evidence = await activities.websiteIntentSignals(item.companyId);
        if (company)
          highIntent.push({
            company: { id: item.companyId, name: company.name, industry: company.industry ?? '' },
            known: true,
            ...deriveBuyingIntent(evidence),
          });
      }
      const result = {
        intent: {
          byClassification: {
            Low: intent.byClassification.Low ?? 0,
            Medium: intent.byClassification.Medium ?? 0,
            High: intent.byClassification.High ?? 0,
          },
          knownCompanies,
          unknownCompanies: Math.max(0, companyIds.length - knownCompanies),
          highIntent,
        },
      };
      if (actor.role === 'Admin' || actor.role === 'Marketing Manager') {
        const website = await activities.websitePeriodSummary({ from, to });
        result.website = website;
      }
      if (actor.role !== 'Marketing Manager') {
        const filter = { source: 'Manual' };
        if (actor.role === 'Sales Representative') {
          const leadIds = await leads.listAccessibleLeadIds({ actor });
          filter.companyId = { $in: companyIds };
          filter.$or = [{ leadId: null }, { leadId: { $in: leadIds } }];
        }
        result.manualActivities = await activities.manualDashboardSummary({
          filter,
          now,
          from,
          to,
        });
      }
      return result;
    },
    async marketingFeed({ actor, page = 1, limit = 20 }) {
      if (!['Admin', 'Marketing Manager'].includes(actor.role))
        throw new ActivityAccessDeniedError();
      const [items, total, anonymousEvents, associatedEvents] = await Promise.all([
        activities.listWebsiteEvents({ filter: {}, skip: (page - 1) * limit, limit }),
        activities.countWebsiteEvents({}),
        activities.countWebsiteEvents({ companyId: null }),
        activities.countWebsiteEvents({ companyId: { $ne: null } }),
      ]);
      return {
        items,
        total,
        anonymousEvents,
        associatedEvents,
        page,
        limit,
      };
    },
    async intentForCompany({ companyId, actor }) {
      if (
        !['Admin', 'Sales Manager', 'Sales Representative', 'Marketing Manager'].includes(
          actor.role,
        )
      )
        throw new ActivityAccessDeniedError();
      const company = await companies.getAccessibleCompany({ companyId, actor });
      if (!company) return null;
      const evidence = await activities.websiteIntentSignals(companyId);
      if (!evidence.length)
        return { known: false, score: null, classification: null, evidence: [] };
      return { known: true, ...deriveBuyingIntent(evidence) };
    },
    async associateWebsiteVisitor({ visitorKeyHash, companyId, contactId, actor, session }) {
      if (!['Admin', 'Sales Manager'].includes(actor.role)) throw new ActivityAccessDeniedError();
      if (typeof visitorKeyHash !== 'string' || !/^[a-f\d]{64}$/iu.test(visitorKeyHash))
        throw new ActivityValidationError('A reviewed website visitor is required.');
      const company = await companies.getAccessibleCompany({ companyId, actor });
      if (!company || company.archivedAt) return null;
      if (contactId) {
        const contact = await contacts.detail({ contactId, actor });
        if (!contact || contact.archivedAt || String(contact.companyId) !== String(companyId))
          return null;
      }
      const result = await activities.associateVisitorEvents({
        visitorKeyHash,
        companyId,
        contactId: contactId ?? null,
        session,
      });
      return result.modifiedCount ?? 0;
    },
    async create({ input, actor }) {
      if (!['Admin', 'Sales Manager', 'Sales Representative'].includes(actor.role))
        throw new ActivityAccessDeniedError();
      const company = await associated({ ...input, actor });
      if (!company) return null;
      if (
        actor.role === 'Sales Representative' &&
        input.responsibleUserId &&
        String(input.responsibleUserId) !== String(actor.userId)
      )
        throw new ActivityAccessDeniedError();
      const responsibleUserId =
        actor.role === 'Sales Representative'
          ? actor.userId
          : (input.responsibleUserId ?? company.assignedRepId);
      if (!(await employeeDirectory.isActiveSalesRepresentative(responsibleUserId)))
        throw new ActivityValidationError(
          'Responsible employee must be an active Sales Representative.',
        );
      if (input.type === 'Task' && !input.dueAt)
        throw new ActivityValidationError('Tasks require a due date.');
      if (input.type !== 'Task' && input.dueAt)
        throw new ActivityValidationError('Only follow-up tasks have due dates.');
      const now = clock();
      const status = input.type === 'Task' ? 'Pending' : 'Completed';
      return withTransaction(async (session) => {
        const created = await activities.create(
          {
            ...input,
            source: 'Manual',
            responsibleUserId,
            createdById: actor.userId,
            status,
            occurredAt: input.occurredAt ?? now,
            completedAt: status === 'Completed' ? now : null,
            completedById: status === 'Completed' ? actor.userId : null,
            revision: 1,
          },
          session,
        );
        await activities.appendHistory(
          {
            activityId: created._id,
            eventType: 'CREATED',
            performedById: actor.userId,
            createdAt: now,
          },
          session,
        );
        return created;
      });
    },
    async detail({ activityId, actor }) {
      const activity = await readableActivity(activityId, actor);
      return activity ? { ...activity, history: await activities.history(activityId) } : null;
    },
    async update({ activityId, input, actor }) {
      if (actor.role === 'Marketing Manager') throw new ActivityAccessDeniedError();
      const current = await readableActivity(activityId, actor);
      if (!current) return null;
      if (current.status !== 'Pending') throw new ActivityLifecycleConflictError();
      if (
        actor.role === 'Sales Representative' &&
        String(current.responsibleUserId) !== String(actor.userId)
      )
        throw new ActivityAccessDeniedError();
      if (current.type !== 'Task' && input.dueAt !== undefined)
        throw new ActivityValidationError('Only follow-up tasks have due dates.');
      if (
        current.type === 'Task' &&
        (input.dueAt === null || (input.dueAt === undefined && !current.dueAt))
      )
        throw new ActivityValidationError('Tasks require a due date.');
      const changes = { ...input };
      delete changes.expectedRevision;
      return withTransaction(async (session) => {
        const updated = await activities.update(
          activityId,
          input.expectedRevision,
          changes,
          session,
        );
        if (!updated) {
          const latest = await activities.find(activityId);
          if (!latest || latest.status !== 'Pending') throw new ActivityLifecycleConflictError();
          throw new ActivityVersionConflictError();
        }
        await activities.appendHistory(
          {
            activityId,
            eventType: 'UPDATED',
            performedById: actor.userId,
            changedFields: Object.keys(changes),
            createdAt: clock(),
          },
          session,
        );
        return updated;
      });
    },
    async transition({ activityId, expectedRevision, status, actor }) {
      if (!managerRoles.includes(actor.role) && actor.role !== 'Sales Representative')
        throw new ActivityAccessDeniedError();
      const current = await readableActivity(activityId, actor);
      if (!current) return null;
      if (current.status !== 'Pending') throw new ActivityLifecycleConflictError();
      if (
        actor.role === 'Sales Representative' &&
        String(current.responsibleUserId) !== String(actor.userId)
      )
        throw new ActivityAccessDeniedError();
      const now = clock();
      return withTransaction(async (session) => {
        const updated = await activities.transition(
          activityId,
          expectedRevision,
          status,
          actor.userId,
          now,
          session,
        );
        if (!updated) {
          const latest = await activities.find(activityId);
          if (!latest || latest.status !== 'Pending') throw new ActivityLifecycleConflictError();
          throw new ActivityVersionConflictError();
        }
        await activities.appendHistory(
          {
            activityId,
            eventType: status.toUpperCase(),
            performedById: actor.userId,
            createdAt: now,
          },
          session,
        );
        return updated;
      });
    },
    async timeline({ recordType, recordId, query, actor }) {
      if (actor.role === 'Marketing Manager') throw new ActivityAccessDeniedError();
      if (recordType === 'companies') {
        if (!(await associated({ companyId: recordId, actor, allowArchivedCompany: true })))
          return null;
      } else if (recordType === 'contacts') {
        const contact = await contacts.detail({ contactId: recordId, actor });
        if (!contact) return null;
        if (
          !(await associated({ companyId: contact.companyId, actor, allowArchivedCompany: true }))
        )
          return null;
      } else {
        const lead = await leads.detail({ leadId: recordId, actor });
        if (
          !lead ||
          !(await associated({ companyId: lead.companyId, actor, allowArchivedCompany: true }))
        )
          return null;
      }
      const associationField = { companies: 'companyId', contacts: 'contactId', leads: 'leadId' }[
        recordType
      ];
      const filter = { source: 'Manual', [associationField]: recordId };
      const result = await list({ query: { ...query, ...filter }, actor });
      return result;
    },
  });
}
