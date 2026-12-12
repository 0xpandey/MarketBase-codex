const managers = ['Admin', 'Sales Manager'];
const asId = (value) => (value ? String(value) : null);
const publicFields = (record, payload) => ({
  id: String(record._id),
  name: payload.name,
  businessEmail: payload.businessEmail,
  companyName: payload.companyName,
  phone: payload.phone ?? '',
  message: payload.message ?? '',
  trackingConsent: Boolean(record.visitorKeyHash),
  companyId: asId(record.companyId),
  contactId: asId(record.contactId),
  associatedAt: record.associatedAt ?? null,
  revision: record.revision,
  createdAt: record.createdAt,
});

export class DemoEnquiryAccessError extends Error {
  constructor() {
    super('This action is not permitted.');
    this.name = 'DemoEnquiryAccessError';
  }
}

export class DemoEnquiryConflictError extends Error {
  constructor() {
    super('The enquiry has changed or is already associated. Refresh and try again.');
    this.name = 'DemoEnquiryConflictError';
  }
}

export function createDemoEnquiriesService({
  enquiries,
  encryption,
  activitiesRuntime,
  companiesRuntime,
  contactsRuntime,
  withTransaction,
  clock = () => new Date(),
}) {
  async function staffView(record, { actor, includeCandidates = false } = {}) {
    const payload = encryption.decrypt(record.encryptedPayload);
    const result = publicFields(record, payload);
    if (includeCandidates) {
      const [companyCandidates, contactCandidates] = await Promise.all([
        Promise.all(
          (record.companyCandidateIds ?? []).map((id) =>
            companiesRuntime.detail({ companyId: String(id), actor }),
          ),
        ),
        Promise.all(
          (record.contactCandidateIds ?? []).map((id) =>
            contactsRuntime.detail({ contactId: String(id), actor }),
          ),
        ),
      ]);
      result.candidates = {
        companies: companyCandidates.filter(Boolean).map((company) => ({
          id: String(company._id),
          name: company.name,
          website: company.website ?? '',
          status: company.status,
        })),
        contacts: contactCandidates
          .filter((contact) => contact && !contact.archivedAt)
          .map((contact) => ({
            id: String(contact._id),
            companyId: String(contact.companyId),
            name: contact.name,
            email: contact.email,
          })),
      };
    }
    return result;
  }

  return Object.freeze({
    async submit({ input }) {
      const email = input.businessEmail.normalize('NFKC').trim().toLowerCase();
      const name = input.name.normalize('NFKC').trim().replace(/\s+/gu, ' ');
      const companyName = input.companyName.normalize('NFKC').trim().replace(/\s+/gu, ' ');
      const visitorKeyHash = input.trackingConsent
        ? activitiesRuntime.websiteEngagement.hashVisitorIdentity(input.visitorId)
        : null;
      const sessionKeyHash = input.trackingConsent
        ? activitiesRuntime.websiteEngagement.hashVisitorIdentity(input.sessionId)
        : null;
      const now = clock();
      const payload = {
        name,
        businessEmail: email,
        companyName,
        phone: input.phone?.trim() ?? '',
        message: input.message?.trim() ?? '',
      };
      const [companyCandidates, contactCandidates] = await Promise.all([
        companiesRuntime.findDemoEnquiryCandidates({ companyName, businessEmail: email }),
        contactsRuntime.findDemoEnquiryCandidates({ email, actor: { role: 'Admin' } }),
      ]);

      const outcome = await withTransaction(async (session) => {
        const existing = await enquiries.findBySubmissionId(input.submissionId, session);
        if (existing) {
          if (input.trackingConsent) {
            await activitiesRuntime.websiteEngagement.recordAcceptedEnquiry({
              input: {
                eventId: `enquiry:${input.submissionId}`,
                visitorId: input.visitorId,
                sessionId: input.sessionId,
                proof: input.visitorProof,
              },
              session,
            });
          }
          return { record: existing, duplicate: true };
        }
        const created = await enquiries.create(
          {
            submissionId: input.submissionId,
            encryptedPayload: encryption.encrypt(payload),
            visitorKeyHash,
            sessionKeyHash,
            companyCandidateIds: companyCandidates.map((candidate) => candidate._id),
            contactCandidateIds: contactCandidates.map((candidate) => candidate._id),
            companyId: null,
            contactId: null,
            revision: 1,
          },
          session,
        );
        await enquiries.appendHistory(
          {
            enquiryId: created._id,
            eventType: 'RECEIVED',
            createdAt: now,
          },
          session,
        );
        if (input.trackingConsent) {
          await activitiesRuntime.websiteEngagement.recordAcceptedEnquiry({
            input: {
              eventId: `enquiry:${input.submissionId}`,
              visitorId: input.visitorId,
              sessionId: input.sessionId,
              proof: input.visitorProof,
            },
            session,
          });
        }
        return { record: created, duplicate: false };
      });
      return { id: String(outcome.record._id), duplicate: outcome.duplicate };
    },

    async list({ actor, page = 1, limit = 20 }) {
      let companyIds;
      if (actor.role === 'Sales Representative') {
        companyIds = await companiesRuntime.listAccessibleCompanyIds({ actor });
      } else if (!managers.includes(actor.role)) {
        throw new DemoEnquiryAccessError();
      }
      const [records, total] = await Promise.all([
        enquiries.list({ companyIds, skip: (page - 1) * limit, limit }),
        enquiries.count(companyIds),
      ]);
      const items = [];
      for (const record of records) items.push(await staffView(record, { actor }));
      return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
    },

    async detail({ enquiryId, actor }) {
      if (!managers.includes(actor.role) && actor.role !== 'Sales Representative')
        throw new DemoEnquiryAccessError();
      const record = await enquiries.findById(enquiryId);
      if (!record) return null;
      if (actor.role === 'Sales Representative') {
        if (!record.companyId) return null;
        if (!(await companiesRuntime.getAccessibleCompany({ companyId: record.companyId, actor })))
          return null;
      }
      const result = await staffView(record, {
        actor,
        includeCandidates: managers.includes(actor.role),
      });
      const reviewHistory = await enquiries.history(record._id);
      result.reviewHistory = reviewHistory.map((entry) => ({
        eventType: entry.eventType,
        createdAt: entry.createdAt,
        companyId: asId(entry.companyId),
        contactId: asId(entry.contactId),
        ...(managers.includes(actor.role) && entry.encryptedNote
          ? { verificationNote: encryption.decrypt(entry.encryptedNote).note }
          : {}),
      }));
      return result;
    },

    async associate({ enquiryId, input, actor }) {
      if (!managers.includes(actor.role)) throw new DemoEnquiryAccessError();
      const company = await companiesRuntime.detail({ companyId: input.companyId, actor });
      if (!company || company.archivedAt) return null;
      if (input.contactId) {
        const contact = await contactsRuntime.detail({ contactId: input.contactId, actor });
        if (!contact || contact.archivedAt || String(contact.companyId) !== String(input.companyId))
          return null;
      }
      const at = clock();
      const encryptedNote = encryption.encrypt({ note: input.verificationNote.trim() });
      return withTransaction(async (session) => {
        const current = await enquiries.findByIdInSession(enquiryId, session);
        if (!current) return null;
        if (current.revision !== input.expectedRevision || current.companyId)
          throw new DemoEnquiryConflictError();
        const updated = await enquiries.associate(
          {
            id: enquiryId,
            revision: input.expectedRevision,
            companyId: input.companyId,
            contactId: input.contactId ?? null,
            note: encryptedNote,
            actorId: actor.userId,
            at,
          },
          session,
        );
        if (!updated) throw new DemoEnquiryConflictError();
        if (current.visitorKeyHash) {
          await activitiesRuntime.associateWebsiteVisitor({
            visitorKeyHash: current.visitorKeyHash,
            companyId: input.companyId,
            contactId: input.contactId,
            actor,
            session,
          });
        }
        await enquiries.appendHistory(
          {
            enquiryId,
            eventType: 'ASSOCIATED',
            performedById: actor.userId,
            companyId: input.companyId,
            contactId: input.contactId ?? null,
            encryptedNote,
            createdAt: at,
          },
          session,
        );
        return publicFields(updated, encryption.decrypt(current.encryptedPayload));
      });
    },

    async marketingSummary() {
      const [totalEnquiries, trackedEnquiries] = await Promise.all([
        enquiries.count(),
        enquiries.countTracked(),
      ]);
      return { totalEnquiries, trackedEnquiries };
    },
    async removeTrackingAssociations({ visitorKeyHash, session }) {
      return enquiries.removeTrackingAssociations({ visitorKeyHash, session });
    },
    async purgeExpired({ cutoff, purgedAt, session }) {
      return enquiries.purgeExpired({ cutoff, purgedAt, session });
    },
  });
}
