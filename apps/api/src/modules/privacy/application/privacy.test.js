import { describe, expect, it, vi } from 'vitest';
import { createPrivacyService } from './privacy.js';

describe('privacy retention and withdrawal', () => {
  it('withdraws only the verified visitor, unlinks retained enquiries, and writes non-PII counts', async () => {
    const session = { transaction: 'isolated-test' };
    const activities = {
      withdrawTrackingConsent: vi.fn(async ({ session: activeSession }) => {
        expect(activeSession).toBe(session);
        return { visitorKeyHash: 'hashed-only', alreadyWithdrawn: false };
      }),
      deleteVisitorWebsiteEvents: vi.fn(async ({ visitorKeyHash, session: activeSession }) => {
        expect(visitorKeyHash).toBe('hashed-only');
        expect(activeSession).toBe(session);
        return { deletedCount: 3 };
      }),
    };
    const enquiries = { removeTrackingAssociations: vi.fn(async () => ({ modifiedCount: 2 })) };
    const deletionAudit = { append: vi.fn(async (event) => event) };
    const withTransaction = vi.fn((work) => work(session));
    const service = createPrivacyService({
      activities,
      enquiries,
      deletionAudit,
      withTransaction,
      clock: () => new Date('2026-12-09T00:00:00Z'),
    });
    await expect(
      service.withdrawTrackingConsent({ visitorId: 'visitor-id', proof: 'secret-proof' }),
    ).resolves.toEqual({ accepted: true });
    expect(enquiries.removeTrackingAssociations).toHaveBeenCalledWith({
      visitorKeyHash: 'hashed-only',
      session,
    });
    expect(deletionAudit.append).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'TRACKING_WITHDRAWAL',
        deletedWebsiteEvents: 3,
        unlinkedEnquiries: 2,
      }),
      session,
    );
    expect(JSON.stringify(deletionAudit.append.mock.calls)).not.toContain('visitor-id');
    expect(JSON.stringify(deletionAudit.append.mock.calls)).not.toContain('secret-proof');
  });

  it('applies fixed retention cutoffs in one idempotent transaction', async () => {
    const now = new Date('2026-12-09T00:00:00Z');
    const activities = { deleteExpiredWebsiteEvents: vi.fn(async () => ({ deletedCount: 4 })) };
    const enquiries = { purgeExpired: vi.fn(async () => 2) };
    const deletionAudit = { append: vi.fn(async () => undefined) };
    const service = createPrivacyService({
      activities,
      enquiries,
      deletionAudit,
      withTransaction: (work) => work({}),
      clock: () => now,
    });
    await expect(service.runRetentionSweep()).resolves.toEqual({
      deletedWebsiteEvents: 4,
      purgedEnquiries: 2,
    });
    expect(activities.deleteExpiredWebsiteEvents.mock.calls[0][0].cutoff.toISOString()).toBe(
      '2026-06-12T00:00:00.000Z',
    );
    expect(enquiries.purgeExpired.mock.calls[0][0].cutoff.toISOString()).toBe(
      '2025-12-09T00:00:00.000Z',
    );
  });
});
