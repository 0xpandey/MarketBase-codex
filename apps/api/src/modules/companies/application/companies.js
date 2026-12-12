import { normalizeCompanyName, normalizeWebsite } from '../domain/companyNormalization.js';

export class DuplicateCompanyCandidatesError extends Error {
  constructor(candidates) {
    super('Possible duplicate companies were found.');
    this.name = 'DuplicateCompanyCandidatesError';
    this.candidates = candidates;
  }
}

export class CompanyVersionConflictError extends Error {
  constructor() {
    super('Company has changed. Refresh the record and try again.');
    this.name = 'CompanyVersionConflictError';
  }
}

export class CompanyAssignmentError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CompanyAssignmentError';
  }
}

export class CompanyLifecycleConflictError extends Error {
  constructor() {
    super('The company lifecycle state has changed. Refresh the record and try again.');
    this.name = 'CompanyLifecycleConflictError';
  }
}

function scopeFor(actor) {
  return actor.role === 'Sales Representative' ? { assignedRepId: actor.userId } : {};
}

export function createCompaniesService({
  companies,
  ownershipEvents,
  lifecycleEvents,
  employeeDirectory,
  notifications,
  emitNotification,
  withTransaction,
}) {
  return Object.freeze({
    async dashboardSummary({ actor }) {
      if (
        !['Admin', 'Sales Manager', 'Sales Representative', 'Marketing Manager'].includes(
          actor.role,
        )
      )
        throw new TypeError('This action is not permitted.');
      const scope = actor.role === 'Sales Representative' ? { assignedRepId: actor.userId } : {};
      const filter = { ...scope, archivedAt: null };
      const [total, statusRows] = await Promise.all([
        companies.count(filter),
        companies.dashboardCounts(filter),
      ]);
      return {
        total,
        byStatus: Object.fromEntries(statusRows.map(({ _id, count }) => [_id, count])),
      };
    },
    async dashboardCompanyIds({ actor }) {
      if (
        !['Admin', 'Sales Manager', 'Sales Representative', 'Marketing Manager'].includes(
          actor.role,
        )
      )
        throw new TypeError('This action is not permitted.');
      const filter = { archivedAt: null };
      if (actor.role === 'Sales Representative') filter.assignedRepId = actor.userId;
      return (await companies.listAccessibleIds(filter)).map(String);
    },
    async findDemoEnquiryCandidates({ companyName, businessEmail }) {
      const normalizedName = normalizeCompanyName(companyName);
      let normalizedDomain;
      const domain = businessEmail.split('@').at(-1);
      try {
        normalizedDomain = normalizeWebsite(domain).domain;
      } catch {
        normalizedDomain = undefined;
      }
      return companies.findDuplicateCandidates({
        normalizedDomain,
        normalizedName,
        scope: {},
      });
    },
    async getAccessibleCompany({ companyId, actor }) {
      const company = await companies.findById(companyId, scopeFor(actor));
      return company
        ? {
            id: String(company._id),
            assignedRepId: String(company.assignedRepId),
            archivedAt: company.archivedAt ?? null,
          }
        : null;
    },
    async listAccessibleCompanyIds({ actor }) {
      if (actor.role === 'Marketing Manager') return [];
      const filter = actor.role === 'Sales Representative' ? { assignedRepId: actor.userId } : {};
      return companies.listAccessibleIds(filter).then((ids) => ids.map(String));
    },
    async create({ input, actor }) {
      const normalizedName = normalizeCompanyName(input.name);
      const { website, domain: normalizedDomain } = normalizeWebsite(input.website);
      const repId = actor.role === 'Sales Representative' ? actor.userId : input.assignedRepId;
      if (actor.role !== 'Sales Representative' && !repId)
        throw new TypeError('assignedRepId is required.');
      if (
        !/^[a-f\d]{24}$/iu.test(String(repId)) ||
        !(await employeeDirectory.isActiveSalesRepresentative(repId))
      ) {
        throw new TypeError('assignedRepId must identify an active Sales Representative.');
      }
      const scope = actor.role === 'Sales Representative' ? { assignedRepId: actor.userId } : {};
      const candidates = await companies.findDuplicateCandidates({
        normalizedDomain,
        normalizedName,
        scope,
      });
      if (candidates.length) throw new DuplicateCompanyCandidatesError(candidates);
      const created = await withTransaction(async (session) => {
        const company = await companies.create(
          {
            name: input.name.normalize('NFKC').trim().replace(/\s+/gu, ' '),
            normalizedName,
            website,
            normalizedDomain,
            status: input.status ?? 'Prospect',
            size: input.size,
            industry: input.industry?.trim(),
            location: input.location,
            assignedRepId: repId,
            createdById: actor.userId,
          },
          session,
        );
        await ownershipEvents.append(
          {
            companyId: company._id,
            previousRepId: null,
            newRepId: repId,
            eventType: 'INITIAL_ASSIGNMENT',
            performedById: actor.userId,
            createdAt: company.createdAt,
          },
          session,
        );
        return company;
      });
      return created;
    },
    async listSalesRepresentatives() {
      return employeeDirectory.listActiveSalesRepresentatives();
    },
    async update({ companyId, input, actor }) {
      const scope = scopeFor(actor);
      const current = await companies.findForUpdate(companyId, scope);
      if (!current) return null;
      if (current.archivedAt) throw new CompanyLifecycleConflictError();
      const changes = {};
      let duplicateFieldsChanged = false;
      if (Object.hasOwn(input, 'name')) {
        changes.name = input.name.normalize('NFKC').trim().replace(/\s+/gu, ' ');
        changes.normalizedName = normalizeCompanyName(input.name);
        duplicateFieldsChanged = true;
      }
      if (Object.hasOwn(input, 'website')) {
        const normalized = normalizeWebsite(input.website);
        if (normalized.website === undefined) {
          changes.$unset = { website: 1, normalizedDomain: 1 };
        } else {
          changes.website = normalized.website;
          changes.normalizedDomain = normalized.domain;
        }
        duplicateFieldsChanged = true;
      }
      for (const key of ['industry', 'status', 'size'])
        if (Object.hasOwn(input, key)) changes[key] = input[key];
      if (input.location)
        for (const key of ['country', 'state', 'city'])
          if (Object.hasOwn(input.location, key)) changes[`location.${key}`] = input.location[key];

      if (duplicateFieldsChanged) {
        const normalizedName = changes.normalizedName ?? current.normalizedName;
        const normalizedDomain = Object.hasOwn(changes, 'normalizedDomain')
          ? changes.normalizedDomain
          : changes.$unset?.normalizedDomain
            ? undefined
            : current.normalizedDomain;
        const candidates = await companies.findDuplicateCandidatesForEdit({
          normalizedDomain,
          normalizedName,
          scope,
          excludeId: companyId,
        });
        if (candidates.length) throw new DuplicateCompanyCandidatesError(candidates);
      }

      const company = await companies.updateProfile({
        companyId,
        scope,
        expectedRevision: input.expectedRevision,
        changes: Object.fromEntries(Object.entries(changes).filter(([key]) => key !== '$unset')),
        unset: changes.$unset,
      });
      if (company) return company;
      const latest = await companies.findForUpdate(companyId, scope);
      if (!latest) return null;
      if (latest.archivedAt) throw new CompanyLifecycleConflictError();
      throw new CompanyVersionConflictError();
    },
    async reassign({ companyId, assignedRepId, expectedRevision, reason, actor }) {
      if (typeof reason !== 'string' || !reason.trim())
        throw new CompanyAssignmentError('A reassignment reason is required.');
      const scope = {};
      let notification = null;
      const result = await withTransaction(async (session) => {
        const current = await companies.findByIdInSession(companyId, scope, session);
        if (!current) return null;
        if (current.revision !== expectedRevision) throw new CompanyVersionConflictError();
        if (current.archivedAt) throw new CompanyLifecycleConflictError();
        if (!/^[a-f\d]{24}$/iu.test(String(assignedRepId)))
          throw new CompanyAssignmentError(
            'assignedRepId must identify an active Sales Representative.',
          );
        if (!(await employeeDirectory.isActiveSalesRepresentative(assignedRepId, session)))
          throw new CompanyAssignmentError(
            'assignedRepId must identify an active Sales Representative.',
          );
        if (String(current.assignedRepId) === String(assignedRepId))
          throw new CompanyAssignmentError(
            'The company is already assigned to this representative.',
          );
        const updated = await companies.assign({
          companyId,
          scope,
          expectedRevision,
          assignedRepId,
          session,
        });
        if (!updated) throw new CompanyVersionConflictError();
        await ownershipEvents.append(
          {
            companyId,
            previousRepId: current.assignedRepId,
            newRepId: assignedRepId,
            eventType: 'REASSIGNMENT',
            reason: reason.trim(),
            performedById: actor.userId,
            createdAt: new Date(),
          },
          session,
        );
        if (notifications?.createEvent) {
          notification = await notifications.createEvent({
            input: {
              recipientUserId: assignedRepId,
              type: 'Company reassigned',
              title: `Company assigned to you: ${updated.name}`,
              companyId: updated._id,
              idempotencyKey: `company-reassigned:${String(updated._id)}:${updated.revision}`,
            },
            session,
          });
        }
        return updated;
      });
      if (notification) emitNotification?.(String(notification.recipientUserId), notification);
      return result;
    },
    async archive({ companyId, expectedRevision, actor }) {
      return withTransaction(async (session) => {
        const current = await companies.findByIdInSession(companyId, {}, session);
        if (!current) return null;
        if (current.revision !== expectedRevision) throw new CompanyVersionConflictError();
        if (current.archivedAt) throw new CompanyLifecycleConflictError();
        const archivedAt = new Date();
        const updated = await companies.archive({
          companyId,
          expectedRevision,
          actorId: actor.userId,
          archivedAt,
          session,
        });
        if (!updated) throw new CompanyVersionConflictError();
        await lifecycleEvents.append(
          {
            companyId,
            eventType: 'ARCHIVED',
            performedById: actor.userId,
            createdAt: archivedAt,
          },
          session,
        );
        return updated;
      });
    },
    async reactivate({ companyId, expectedRevision, actor }) {
      return withTransaction(async (session) => {
        const current = await companies.findByIdInSession(companyId, {}, session);
        if (!current) return null;
        if (current.revision !== expectedRevision) throw new CompanyVersionConflictError();
        if (!current.archivedAt) throw new CompanyLifecycleConflictError();
        const reactivatedAt = new Date();
        const updated = await companies.reactivate({ companyId, expectedRevision, session });
        if (!updated) throw new CompanyVersionConflictError();
        await lifecycleEvents.append(
          {
            companyId,
            eventType: 'REACTIVATED',
            performedById: actor.userId,
            createdAt: reactivatedAt,
          },
          session,
        );
        return updated;
      });
    },
    async ownershipHistory({ companyId, actor, page, limit }) {
      const company = await companies.findById(companyId, scopeFor(actor));
      if (!company) return null;
      const skip = (page - 1) * limit;
      const [events, total] = await Promise.all([
        ownershipEvents.readForCompany({ companyId, skip, limit }),
        ownershipEvents.countForCompany(companyId),
      ]);
      const userIds = [
        ...new Set(
          events.flatMap((event) =>
            [event.previousRepId, event.newRepId, event.performedById].filter(Boolean).map(String),
          ),
        ),
      ];
      const users = await employeeDirectory.getSafeUserProjections(userIds);
      const byId = new Map(users.map((user) => [user.id, user]));
      const projection = (id) => (id ? (byId.get(String(id)) ?? { id: String(id) }) : null);
      return {
        items: events.map((event) => ({
          previousRepresentative: projection(event.previousRepId),
          newRepresentative: projection(event.newRepId),
          eventType: event.eventType,
          reason: event.reason ?? null,
          performedBy: projection(event.performedById),
          createdAt: event.createdAt,
        })),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      };
    },
    async lifecycleHistory({ companyId, actor, page, limit }) {
      const company = await companies.findById(companyId, scopeFor(actor));
      if (!company) return null;
      const skip = (page - 1) * limit;
      const [events, total] = await Promise.all([
        lifecycleEvents.readForCompany({ companyId, skip, limit }),
        lifecycleEvents.countForCompany(companyId),
      ]);
      const userIds = [...new Set(events.map((event) => String(event.performedById)))];
      const users = await employeeDirectory.getSafeUserProjections(userIds);
      const byId = new Map(users.map((user) => [user.id, user]));
      return {
        items: events.map((event) => ({
          eventType: event.eventType,
          performedBy: byId.get(String(event.performedById)) ?? { id: String(event.performedById) },
          createdAt: event.createdAt,
        })),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      };
    },
    async list({ query, actor }) {
      const filter = actor.role === 'Sales Representative' ? { assignedRepId: actor.userId } : {};
      const archiveStatus = query.archiveStatus ?? 'active';
      if (archiveStatus === 'active') filter.archivedAt = null;
      if (archiveStatus === 'archived') filter.archivedAt = { $ne: null };
      for (const key of ['status', 'size', 'industry'])
        if (query[key] !== undefined) filter[key] = query[key];
      if (query.country !== undefined) filter['location.country'] = query.country;
      if (query.state !== undefined) filter['location.state'] = query.state;
      if (query.city !== undefined) filter['location.city'] = query.city;
      if (query.assignedRepId !== undefined) filter.assignedRepId = query.assignedRepId;
      const page = Number(query.page ?? 1),
        limit = Number(query.limit ?? 20);
      const requestedSortField = query.sortBy ?? 'createdAt',
        sortField = requestedSortField === 'name' ? 'normalizedName' : requestedSortField,
        direction = query.sortOrder === 'asc' ? 1 : -1;
      const sort = { [sortField]: direction, _id: direction };
      let search;
      if (query.search !== undefined) {
        const normalized = query.search
          .normalize('NFKC')
          .trim()
          .replace(/\s+/gu, ' ')
          .toLowerCase();
        const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
        search = { regex: new RegExp(escaped, 'u') };
      }
      const [items, total] = await Promise.all([
        companies.list({ filter, search, sort, skip: (page - 1) * limit, limit }),
        companies.count(filter, search),
      ]);
      return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
    },
    async detail({ companyId, actor }) {
      const filter = actor.role === 'Sales Representative' ? { assignedRepId: actor.userId } : {};
      if (!/^[a-f\d]{24}$/iu.test(companyId)) return null;
      return companies.findById(companyId, filter);
    },
  });
}
