const allowedRoles = ['Admin', 'Marketing Manager'];

export class MarketingAccessError extends Error {
  constructor() {
    super('This action is not permitted.');
    this.name = 'MarketingAccessError';
  }
}

export function createMarketingService({
  activitiesRuntime,
  companiesRuntime,
  contactsRuntime,
  enquiriesRuntime,
}) {
  return Object.freeze({
    async overview({ actor, page = 1, limit = 20 }) {
      if (!allowedRoles.includes(actor.role)) throw new MarketingAccessError();
      const [feed, companies, enquirySummary] = await Promise.all([
        activitiesRuntime.marketingFeed({ actor, page, limit }),
        companiesRuntime.list({ query: { page, limit, archiveStatus: 'active' }, actor }),
        enquiriesRuntime.marketingSummary(),
      ]);

      const recent = [];
      for (const activity of feed.items) {
        const company = activity.companyId
          ? await companiesRuntime.detail({ companyId: String(activity.companyId), actor })
          : null;
        const contact = activity.contactId
          ? await contactsRuntime.detail({ contactId: String(activity.contactId), actor })
          : null;
        recent.push({
          type: activity.type,
          occurredAt: activity.occurredAt,
          company: company ? { id: String(company._id), name: company.name } : null,
          contact: contact ? { id: String(contact._id), name: contact.name } : null,
        });
      }

      const intent = [];
      for (const company of companies.items) {
        const result = await activitiesRuntime.intentForCompany({
          companyId: String(company._id),
          actor,
        });
        intent.push({
          company: {
            id: String(company._id),
            name: company.name,
            industry: company.industry ?? '',
            size: company.size ?? null,
            location: company.location ?? {},
          },
          ...(result ?? { known: false, score: null, classification: null, evidence: [] }),
        });
      }

      return {
        engagement: {
          totalEvents: feed.total,
          anonymousEvents: feed.anonymousEvents,
          associatedEvents: feed.associatedEvents,
          recent,
          pagination: {
            page: feed.page,
            limit: feed.limit,
            total: feed.total,
            totalPages: Math.ceil(feed.total / feed.limit),
          },
        },
        intent: {
          companies: intent,
          pagination: companies.pagination,
        },
        enquiries: enquirySummary,
      };
    },
  });
}
