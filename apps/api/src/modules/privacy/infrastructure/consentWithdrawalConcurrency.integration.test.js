import mongoose from 'mongoose';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../../../config/env.js';
import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';
import { createActivitiesRuntime } from '../../activities/index.js';
import { Activity } from '../../activities/infrastructure/activity.model.js';
import { VisitorConsent } from '../../activities/infrastructure/visitorConsent.model.js';
import { createPrivacyService } from '../application/privacy.js';

const testUri = new URL(env.MONGODB_URI);
testUri.pathname = `/mp_consent_withdraw_race_${randomUUID().slice(0, 12)}`;

describe('website consent withdrawal concurrency', () => {
  let activitiesRuntime;
  let privacyService;

  beforeAll(async () => {
    await mongoose.connect(testUri.toString(), { serverSelectionTimeoutMS: 3000 });
    await Promise.all([Activity.init(), VisitorConsent.init()]);
    activitiesRuntime = createActivitiesRuntime({
      companiesRuntime: {
        getAccessibleCompany: vi.fn(async ({ companyId }) => ({ id: String(companyId) })),
      },
      contactsRuntime: {},
      leadsRuntime: {},
      employeeDirectory: {},
    });
    privacyService = createPrivacyService({
      activities: activitiesRuntime,
      enquiries: { removeTrackingAssociations: vi.fn().mockResolvedValue({ modifiedCount: 0 }) },
      deletionAudit: { append: vi.fn().mockResolvedValue(undefined) },
      withTransaction: withDatabaseTransaction,
    });
  });

  afterAll(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  it('serializes ingestion and withdrawal so no Website event survives withdrawal', async () => {
    const visitorId = randomUUID();
    const sessionId = randomUUID();
    const proof = randomBytes(32).toString('base64url');
    await activitiesRuntime.recordTrackingConsent({ visitorId, proof });

    const [eventResult, withdrawalResult] = await Promise.allSettled([
      activitiesRuntime.websiteEngagement.record({
        input: {
          eventId: randomUUID(),
          visitorId,
          sessionId,
          proof,
          type: 'Homepage',
          consent: true,
        },
        consent: true,
      }),
      privacyService.withdrawTrackingConsent({ visitorId, proof }),
    ]);

    expect(withdrawalResult).toMatchObject({ status: 'fulfilled', value: { accepted: true } });
    if (eventResult.status === 'rejected') {
      expect(eventResult.reason.name).toBe('WebsiteEventValidationError');
    } else {
      expect(eventResult.value).toMatchObject({ accepted: true });
    }
    const consent = await VisitorConsent.findOne({
      visitorKeyHash: activitiesRuntime.websiteEngagement.hashVisitorIdentity(visitorId),
    }).lean();
    const survivingEvents = await Activity.find({
      source: 'Website',
      visitorKeyHash: activitiesRuntime.websiteEngagement.hashVisitorIdentity(visitorId),
    }).lean();
    expect(consent.withdrawnAt).toBeInstanceOf(Date);
    expect(survivingEvents).toHaveLength(0);
  });

  it('recalculates Buying Intent from retained facts after a retention sweep', async () => {
    const now = new Date('2026-12-09T00:00:00.000Z');
    const companyId = new mongoose.Types.ObjectId();
    await Activity.create({
      source: 'Website',
      type: 'Pricing page',
      title: 'Viewed pricing information',
      eventId: randomUUID(),
      visitorKeyHash: randomBytes(32).toString('hex'),
      sessionKeyHash: randomBytes(32).toString('hex'),
      companyId,
      contactId: null,
      leadId: null,
      occurredAt: new Date(now.getTime() - 181 * 24 * 60 * 60 * 1000),
      revision: 1,
    });
    const privacy = createPrivacyService({
      activities: activitiesRuntime,
      enquiries: { purgeExpired: vi.fn().mockResolvedValue(0) },
      deletionAudit: { append: vi.fn().mockResolvedValue(undefined) },
      withTransaction: withDatabaseTransaction,
      clock: () => now,
    });

    await expect(
      activitiesRuntime.intentForCompany({
        companyId: String(companyId),
        actor: { userId: new mongoose.Types.ObjectId(), role: 'Admin' },
      }),
    ).resolves.toMatchObject({ known: true, score: 20, classification: 'Low' });
    await expect(privacy.runRetentionSweep()).resolves.toMatchObject({ deletedWebsiteEvents: 1 });
    await expect(
      activitiesRuntime.intentForCompany({
        companyId: String(companyId),
        actor: { userId: new mongoose.Types.ObjectId(), role: 'Admin' },
      }),
    ).resolves.toMatchObject({ known: false, score: null, evidence: [] });
  });
});
