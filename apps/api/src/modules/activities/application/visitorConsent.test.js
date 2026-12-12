import { describe, expect, it, vi } from 'vitest';
import { createVisitorConsentService, VisitorConsentRequiredError } from './visitorConsent.js';

const visitorId = '474b4606-6bfa-47c1-bfcc-dae5a5d97f36';
const proof = 'a'.repeat(43);

describe('visitor consent proof', () => {
  it('accepts events only with a valid unexpired consent proof', async () => {
    const repository = { consumeVisitorConsent: vi.fn(async () => null) };
    const service = createVisitorConsentService({
      repository,
      hashIdentity: (value) => `hash:${value}`,
      withTransaction: (work) => work({}),
      clock: () => new Date('2026-12-09T00:00:00Z'),
    });
    await expect(service.consume({ visitorId, proof })).rejects.toBeInstanceOf(
      VisitorConsentRequiredError,
    );
    expect(repository.consumeVisitorConsent).toHaveBeenCalledWith({
      visitorKeyHash: `hash:${visitorId}`,
      proofHash: `hash:${proof}`,
      now: new Date('2026-12-09T00:00:00Z'),
      session: undefined,
    });
  });

  it('rejects malformed identities before repository access', async () => {
    const repository = { consumeVisitorConsent: vi.fn() };
    const service = createVisitorConsentService({
      repository,
      hashIdentity: (value) => value,
      withTransaction: vi.fn(),
    });
    await expect(service.withdraw({ visitorId: 'someone-elses-id', proof })).rejects.toBeInstanceOf(
      VisitorConsentRequiredError,
    );
    expect(repository.consumeVisitorConsent).not.toHaveBeenCalled();
  });
});
