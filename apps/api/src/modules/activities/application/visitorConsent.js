const VISITOR_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/iu;
const proofPattern = /^[A-Za-z0-9_-]{43}$/u;

export class VisitorConsentRequiredError extends Error {
  constructor() {
    super('Active tracking consent is required.');
    this.name = 'VisitorConsentRequiredError';
  }
}
export class VisitorConsentConflictError extends Error {
  constructor() {
    super('Tracking consent changed. Create a new visitor identity and consent again.');
    this.name = 'VisitorConsentConflictError';
  }
}

export function createVisitorConsentService({
  repository,
  hashIdentity,
  withTransaction,
  clock = () => new Date(),
}) {
  function identity(visitorId, proof) {
    if (
      typeof visitorId !== 'string' ||
      !uuid.test(visitorId) ||
      typeof proof !== 'string' ||
      !proofPattern.test(proof)
    )
      throw new VisitorConsentRequiredError();
    return { visitorKeyHash: hashIdentity(visitorId), proofHash: hashIdentity(proof) };
  }

  return Object.freeze({
    async grant({ visitorId, proof }) {
      const { visitorKeyHash, proofHash } = identity(visitorId, proof);
      const now = clock();
      const record = {
        visitorKeyHash,
        proofHash,
        grantedAt: now,
        expiresAt: new Date(now.getTime() + VISITOR_LIFETIME_MS),
        withdrawnAt: null,
        revision: 1,
      };
      try {
        return await withTransaction(async (session) => {
          const current = await repository.findVisitorConsent({ visitorKeyHash, session });
          if (current) {
            if (
              current.proofHash === proofHash &&
              current.withdrawnAt === null &&
              current.expiresAt > now
            )
              return { accepted: true, duplicate: true, expiresAt: current.expiresAt };
            throw new VisitorConsentConflictError();
          }
          await repository.createVisitorConsent(record, session);
          return { accepted: true, duplicate: false, expiresAt: record.expiresAt };
        });
      } catch (error) {
        if (error?.code !== 11000) throw error;
        const current = await repository.findVisitorConsent({ visitorKeyHash });
        if (
          current?.proofHash === proofHash &&
          current.withdrawnAt === null &&
          current.expiresAt > now
        )
          return { accepted: true, duplicate: true, expiresAt: current.expiresAt };
        throw new VisitorConsentConflictError();
      }
    },
    async consume({ visitorId, proof, session }) {
      const keys = identity(visitorId, proof);
      const consent = await repository.consumeVisitorConsent({ ...keys, now: clock(), session });
      if (!consent) throw new VisitorConsentRequiredError();
      return consent;
    },
    async withdraw({ visitorId, proof, session }) {
      const keys = identity(visitorId, proof);
      const now = clock();
      const withdrawn = await repository.withdrawVisitorConsent({ ...keys, now, session });
      if (withdrawn) return { visitorKeyHash: keys.visitorKeyHash, alreadyWithdrawn: false };
      const current = await repository.findVisitorConsent({
        visitorKeyHash: keys.visitorKeyHash,
        session,
      });
      if (current?.proofHash === keys.proofHash && current.withdrawnAt)
        return { visitorKeyHash: keys.visitorKeyHash, alreadyWithdrawn: true };
      throw new VisitorConsentRequiredError();
    },
  });
}
