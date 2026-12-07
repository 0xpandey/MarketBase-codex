import { normalizeCompanyName, normalizeWebsite } from '../domain/companyNormalization.js';

export class DuplicateCompanyCandidatesError extends Error {
  constructor(candidates) {
    super('Possible duplicate companies were found.');
    this.name = 'DuplicateCompanyCandidatesError';
    this.candidates = candidates;
  }
}

export function createCompaniesService({ companies, employeeDirectory }) {
  return Object.freeze({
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
      const created = await companies.create({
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
      });
      return created;
    },
    async list({ query, actor }) {
      const filter = actor.role === 'Sales Representative' ? { assignedRepId: actor.userId } : {};
      for (const key of ['status', 'size', 'industry'])
        if (query[key] !== undefined) filter[key] = query[key];
      if (query.country !== undefined) filter['location.country'] = query.country;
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
