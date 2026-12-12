const WEBSITE_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;
const ENQUIRY_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;
const DELETION_AUDIT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;

export class PrivacyRequestError extends Error {
  constructor() {
    super('The privacy request could not be verified.');
    this.name = 'PrivacyRequestError';
  }
}

export function createPrivacyService({
  activities,
  enquiries,
  deletionAudit,
  withTransaction,
  clock = () => new Date(),
}) {
  async function audit(eventType, counts, at, session) {
    if (!counts.deletedWebsiteEvents && !counts.unlinkedEnquiries && !counts.purgedEnquiries)
      return;
    await deletionAudit.append(
      {
        eventType,
        deletedWebsiteEvents: counts.deletedWebsiteEvents ?? 0,
        unlinkedEnquiries: counts.unlinkedEnquiries ?? 0,
        purgedEnquiries: counts.purgedEnquiries ?? 0,
        createdAt: at,
        expiresAt: new Date(at.getTime() + DELETION_AUDIT_RETENTION_MS),
      },
      session,
    );
  }

  return Object.freeze({
    async withdrawTrackingConsent({ visitorId, proof }) {
      try {
        const at = clock();
        return await withTransaction(async (session) => {
          const consent = await activities.withdrawTrackingConsent({ visitorId, proof, session });
          if (consent.alreadyWithdrawn) return { accepted: true };
          const events = await activities.deleteVisitorWebsiteEvents({
            visitorKeyHash: consent.visitorKeyHash,
            session,
          });
          const enquiriesChanged = await enquiries.removeTrackingAssociations({
            visitorKeyHash: consent.visitorKeyHash,
            session,
          });
          await audit(
            'TRACKING_WITHDRAWAL',
            {
              deletedWebsiteEvents: events.deletedCount ?? 0,
              unlinkedEnquiries: enquiriesChanged.modifiedCount ?? 0,
            },
            at,
            session,
          );
          return { accepted: true };
        });
      } catch (error) {
        if (['VisitorConsentRequiredError', 'VisitorConsentConflictError'].includes(error?.name))
          throw new PrivacyRequestError();
        throw error;
      }
    },
    async runRetentionSweep({ now = clock() } = {}) {
      const websiteCutoff = new Date(now.getTime() - WEBSITE_RETENTION_MS);
      const enquiryCutoff = new Date(now.getTime() - ENQUIRY_RETENTION_MS);
      return withTransaction(async (session) => {
        const website = await activities.deleteExpiredWebsiteEvents({
          cutoff: websiteCutoff,
          session,
        });
        const purgedEnquiries = await enquiries.purgeExpired({
          cutoff: enquiryCutoff,
          purgedAt: now,
          session,
        });
        await audit(
          'WEBSITE_RETENTION',
          { deletedWebsiteEvents: website.deletedCount ?? 0 },
          now,
          session,
        );
        await audit('ENQUIRY_RETENTION', { purgedEnquiries }, now, session);
        return { deletedWebsiteEvents: website.deletedCount ?? 0, purgedEnquiries };
      });
    },
  });
}
