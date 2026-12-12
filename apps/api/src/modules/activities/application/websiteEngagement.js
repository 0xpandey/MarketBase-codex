export const WEBSITE_SIGNAL_POINTS = Object.freeze({
  Homepage: 5,
  'Product page': 10,
  'Pricing page': 20,
  'Brochure download': 15,
  'Contact form': 30,
  'Repeat visit': 10,
});

const eventTitles = Object.freeze({
  Homepage: 'Viewed homepage',
  'Product page': 'Viewed product features',
  'Pricing page': 'Viewed pricing information',
  'Brochure download': 'Downloaded product brochure',
  'Contact form': 'Submitted a demo enquiry',
  'Repeat visit': 'Returned in a new visit session',
});

export class WebsiteEventValidationError extends Error {
  constructor() {
    super('The website event is invalid or tracking consent is missing.');
    this.name = 'WebsiteEventValidationError';
  }
}

const duplicateKey = (error) => error?.code === 11000;

export function createWebsiteEngagementService({
  activities,
  visitorConsent,
  hashIdentity,
  withTransaction,
  clock = () => new Date(),
}) {
  async function recordEvent({
    input,
    consent,
    acceptedEnquiry = false,
    retryAfterRepeatConflict = false,
    transactionSession = null,
  }) {
    if (
      consent !== true ||
      !eventTitles[input?.type] ||
      (input.type === 'Contact form' && !acceptedEnquiry) ||
      typeof input.eventId !== 'string' ||
      typeof input.visitorId !== 'string' ||
      typeof input.sessionId !== 'string' ||
      typeof input.proof !== 'string'
    ) {
      throw new WebsiteEventValidationError();
    }

    const visitorKeyHash = hashIdentity(input.visitorId);
    const sessionKeyHash = hashIdentity(input.sessionId);
    const occurredAt = clock();
    try {
      const work = async (session) => {
        await visitorConsent.consume({ visitorId: input.visitorId, proof: input.proof, session });
        const previous = await activities.findWebsiteEvent(input.eventId, session);
        if (previous) return { accepted: true, duplicate: true };
        const previousSignal = await activities.findWebsiteSignal(
          { visitorKeyHash, sessionKeyHash, type: input.type },
          session,
        );
        if (previousSignal) return { accepted: true, duplicate: true };

        const isRepeatSession = await activities.hasPreviousVisitorSession(
          visitorKeyHash,
          sessionKeyHash,
          session,
        );
        const created = await activities.create(
          {
            source: 'Website',
            type: input.type,
            title: eventTitles[input.type],
            status: undefined,
            eventId: input.eventId,
            visitorKeyHash,
            sessionKeyHash,
            companyId: null,
            contactId: null,
            leadId: null,
            occurredAt,
            revision: 1,
          },
          session,
        );

        if (isRepeatSession) {
          const repeatId = `repeat:${hashIdentity(`${visitorKeyHash}:${sessionKeyHash}`)}`;
          const awarded = await activities.findWebsiteEvent(repeatId, session);
          if (!awarded) {
            await activities.create(
              {
                source: 'Website',
                type: 'Repeat visit',
                title: eventTitles['Repeat visit'],
                eventId: repeatId,
                visitorKeyHash,
                sessionKeyHash,
                companyId: null,
                contactId: null,
                leadId: null,
                occurredAt,
                revision: 1,
              },
              session,
            );
          }
        }

        return { accepted: true, duplicate: false, activityId: String(created._id) };
      };
      return transactionSession ? await work(transactionSession) : await withTransaction(work);
    } catch (error) {
      if (!duplicateKey(error)) throw error;
      const existing = await activities.findWebsiteEvent(input.eventId);
      if (existing) return { accepted: true, duplicate: true };
      const existingSignal = await activities.findWebsiteSignal({
        visitorKeyHash,
        sessionKeyHash,
        type: input.type,
      });
      if (existingSignal) return { accepted: true, duplicate: true };
      const repeatId = `repeat:${hashIdentity(`${visitorKeyHash}:${sessionKeyHash}`)}`;
      if (!retryAfterRepeatConflict && (await activities.findWebsiteEvent(repeatId))) {
        return recordEvent({
          input,
          consent,
          acceptedEnquiry,
          retryAfterRepeatConflict: true,
          transactionSession,
        });
      }
      throw error;
    }
  }

  return Object.freeze({
    hashVisitorIdentity: hashIdentity,
    record: (args) => recordEvent(args),
    recordAcceptedEnquiry: ({ input, session }) =>
      recordEvent({
        input: { ...input, type: 'Contact form' },
        consent: true,
        acceptedEnquiry: true,
        transactionSession: session,
      }),
  });
}

export function deriveBuyingIntent(activities) {
  const seenSignals = new Set();
  const eligible = activities.filter((activity, index) => {
    if (activity.source !== 'Website' || !WEBSITE_SIGNAL_POINTS[activity.type]) return false;
    const key =
      activity.visitorKeyHash && activity.sessionKeyHash
        ? `${activity.visitorKeyHash}:${activity.sessionKeyHash}:${activity.type}`
        : (activity._id ?? `legacy:${index}`);
    if (seenSignals.has(key)) return false;
    seenSignals.add(key);
    return true;
  });
  const points = eligible.reduce(
    (total, activity) => total + WEBSITE_SIGNAL_POINTS[activity.type],
    0,
  );
  const score = Math.min(100, points);
  return Object.freeze({
    score,
    classification: score >= 70 ? 'High' : score >= 40 ? 'Medium' : 'Low',
    evidence: eligible.map((activity) => ({
      type: activity.type,
      points: WEBSITE_SIGNAL_POINTS[activity.type],
      occurredAt: activity.occurredAt,
    })),
  });
}
