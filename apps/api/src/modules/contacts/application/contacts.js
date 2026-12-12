const emailKey = (value) => value.normalize('NFKC').trim().toLowerCase();
export class ContactVersionConflictError extends Error {
  constructor() {
    super('Contact has changed. Refresh the record and try again.');
  }
}
export function createContactsService({
  contacts,
  companies,
  leads,
  withTransaction = (work) => work(null),
}) {
  async function parent(companyId, actor) {
    return companies.getAccessibleCompany({ companyId, actor });
  }
  async function accessible(contactId, actor) {
    const contact = await contacts.findById(contactId);
    if (!contact) return null;
    const company = await parent(contact.companyId, actor);
    return company ? { contact, company } : null;
  }
  async function visibleDuplicates(normalizedEmail, actor, excludeId) {
    const candidates = await contacts.duplicates(normalizedEmail, excludeId);
    const visible = [];
    for (const candidate of candidates) {
      if (await parent(candidate.companyId, actor)) visible.push(candidate);
    }
    return visible;
  }
  return Object.freeze({
    async dashboardCount({ companyIds }) {
      return contacts.countForCompanies(companyIds?.length ? companyIds : null);
    },
    async findDemoEnquiryCandidates({ email, actor }) {
      if (!['Admin', 'Sales Manager'].includes(actor.role)) return [];
      const candidates = await contacts.duplicates(emailKey(email));
      return candidates.map((candidate) => ({
        _id: String(candidate._id),
        companyId: String(candidate.companyId),
        name: candidate.name,
        email: candidate.email,
      }));
    },
    async list({ companyId, query, actor }) {
      const company = await parent(companyId, actor);
      if (!company) return null;
      const filter = {
        companyId,
        archivedAt:
          query.archiveStatus === 'all'
            ? undefined
            : query.archiveStatus === 'archived'
              ? { $ne: null }
              : null,
      };
      delete filter.undefined;
      const regex = query.search
        ? new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'iu')
        : null;
      const skip = (query.page - 1) * query.limit;
      const [items, total] = await Promise.all([
        contacts.list(
          filter,
          regex ? { regex } : null,
          { [query.sortBy]: query.sortOrder === 'asc' ? 1 : -1, _id: 1 },
          skip,
          query.limit,
        ),
        contacts.count(filter, regex ? { regex } : null),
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
    async create({ companyId, input, actor }) {
      const company = await parent(companyId, actor);
      if (!company || company.archivedAt) return null;
      const email = input.email.trim();
      const normalizedEmail = emailKey(email);
      const duplicates = await visibleDuplicates(normalizedEmail, actor);
      if (duplicates.length) return { duplicates };
      return { contact: await contacts.create({ ...input, email, normalizedEmail, companyId }) };
    },
    async detail({ contactId, actor }) {
      const value = await accessible(contactId, actor);
      return value?.contact ?? null;
    },
    async update({ contactId, input, actor }) {
      const value = await accessible(contactId, actor);
      if (!value) return null;
      if (value.contact.archivedAt) return { lifecycleConflict: true };
      const changes = { ...input };
      if (changes.email !== undefined) {
        changes.normalizedEmail = emailKey(changes.email);
        const duplicates = await visibleDuplicates(changes.normalizedEmail, actor, contactId);
        if (duplicates.length) return { duplicates };
      }
      const updated = await contacts.update(contactId, input.expectedRevision, changes);
      if (!updated) throw new ContactVersionConflictError();
      return { contact: updated };
    },
    async transfer({ contactId, companyId, revision, reason, actor }) {
      if (!['Admin', 'Sales Manager'].includes(actor.role) || !reason?.trim())
        throw new TypeError('Transfer is not permitted.');
      const value = await accessible(contactId, actor);
      const destination = await parent(companyId, actor);
      if (!value || !destination || destination.archivedAt) return null;
      return withTransaction(async (session) => {
        if (await leads.hasLeadForContact(contactId, session))
          throw new TypeError('Contact cannot be transferred while a lead references it.');
        const updated = await contacts.transfer(contactId, revision, companyId, session);
        if (!updated) throw new ContactVersionConflictError();
        await contacts.appendHistory(
          {
            contactId,
            eventType: 'TRANSFERRED',
            previousCompanyId: value.contact.companyId,
            newCompanyId: companyId,
            performedById: actor.userId,
            reason: reason.trim(),
            createdAt: new Date(),
          },
          session,
        );
        return updated;
      });
    },
    async lifecycle({ contactId, revision, actor, action }) {
      if (actor.role === 'Marketing Manager') throw new TypeError('This action is not permitted.');
      const value = await accessible(contactId, actor);
      if (!value) return null;
      const archivedAt = action === 'archive' ? new Date() : null;
      return withTransaction(async (session) => {
        const updated = await contacts.lifecycle(contactId, revision, archivedAt, session);
        if (!updated) throw new ContactVersionConflictError();
        await contacts.appendHistory(
          {
            contactId,
            eventType: action === 'archive' ? 'ARCHIVED' : 'REACTIVATED',
            performedById: actor.userId,
            createdAt: new Date(),
          },
          session,
        );
        return updated;
      });
    },
    async registerLeadAssociation({ contactId, companyId, expectedRevision, session }) {
      return contacts.registerLeadAssociation(contactId, companyId, expectedRevision, session);
    },
    async companyRelations({ companyId, actor }) {
      if (!(await parent(companyId, actor))) return null;
      const [items] = await Promise.all([
        contacts.list({ companyId, archivedAt: null }, null, { name: 1, _id: 1 }, 0, 100),
      ]);
      return items;
    },
  });
}
