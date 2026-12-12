import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createWebsiteEngagementService, deriveBuyingIntent } from './websiteEngagement.js';

function setup() {
  const events = new Map();
  const activities = {
    findWebsiteEvent: vi.fn(async (eventId) => events.get(eventId) ?? null),
    findWebsiteSignal: vi.fn(
      async ({ visitorKeyHash, sessionKeyHash, type }) =>
        [...events.values()].find(
          (event) =>
            event.visitorKeyHash === visitorKeyHash &&
            event.sessionKeyHash === sessionKeyHash &&
            event.type === type,
        ) ?? null,
    ),
    hasPreviousVisitorSession: vi.fn(async (visitorKeyHash, sessionKeyHash) =>
      [...events.values()].some(
        (event) =>
          event.visitorKeyHash === visitorKeyHash && event.sessionKeyHash !== sessionKeyHash,
      ),
    ),
    create: vi.fn(async (event) => {
      const created = { _id: String(events.size + 1), ...event };
      events.set(event.eventId, created);
      return created;
    }),
  };
  const visitorConsent = { consume: vi.fn(async () => ({ accepted: true })) };
  const service = createWebsiteEngagementService({
    activities,
    visitorConsent,
    hashIdentity: (value) => createHash('sha256').update(value).digest('hex'),
    withTransaction: (work) => work({ id: 'session' }),
    clock: () => new Date('2026-12-09T10:00:00.000Z'),
  });
  return { service, activities, events };
}

describe('website engagement', () => {
  it('rejects events without opt-in and does not record a public contact-form signal', async () => {
    const { service, activities } = setup();
    const input = {
      eventId: 'event-1',
      visitorId: 'visitor-1',
      sessionId: 'session-1',
      proof: 'a'.repeat(43),
      type: 'Homepage',
    };
    await expect(service.record({ input, consent: false })).rejects.toThrow(/invalid/i);
    await expect(
      service.record({ input: { ...input, type: 'Contact form' }, consent: true }),
    ).rejects.toThrow(/invalid/i);
    expect(activities.create).not.toHaveBeenCalled();
  });

  it('records anonymous events with server time and deduplicates the event identity', async () => {
    const { service, activities } = setup();
    const input = {
      eventId: 'event-1',
      visitorId: 'visitor-1',
      sessionId: 'session-1',
      proof: 'a'.repeat(43),
      type: 'Homepage',
    };
    await expect(service.record({ input, consent: true })).resolves.toMatchObject({
      duplicate: false,
    });
    await expect(service.record({ input, consent: true })).resolves.toMatchObject({
      duplicate: true,
    });
    expect(activities.create).toHaveBeenCalledTimes(1);
    expect(activities.create.mock.calls[0][0]).toMatchObject({
      source: 'Website',
      type: 'Homepage',
      companyId: null,
      contactId: null,
      occurredAt: new Date('2026-12-09T10:00:00.000Z'),
    });
  });

  it('awards Repeat visit once when the same visitor starts a distinct session', async () => {
    const { service, events, activities } = setup();
    await service.record({
      input: {
        eventId: 'event-1',
        visitorId: 'visitor-1',
        sessionId: 'session-1',
        proof: 'a'.repeat(43),
        type: 'Homepage',
      },
      consent: true,
    });
    await service.record({
      input: {
        eventId: 'event-2',
        visitorId: 'visitor-1',
        sessionId: 'session-2',
        proof: 'a'.repeat(43),
        type: 'Product page',
      },
      consent: true,
    });
    await service.record({
      input: {
        eventId: 'event-3',
        visitorId: 'visitor-1',
        sessionId: 'session-2',
        proof: 'a'.repeat(43),
        type: 'Pricing page',
      },
      consent: true,
    });
    expect(
      [...events.values()].filter((activity) => activity.type === 'Repeat visit'),
    ).toHaveLength(1);
    expect(activities.create).toHaveBeenCalledTimes(4);
  });

  it('does not add more score when the same signal is clicked repeatedly in one session', async () => {
    const { service, activities } = setup();
    const first = {
      visitorId: 'visitor-1',
      sessionId: 'session-1',
      proof: 'a'.repeat(43),
      type: 'Product page',
    };
    await service.record({ input: { ...first, eventId: 'event-1' }, consent: true });
    await expect(
      service.record({ input: { ...first, eventId: 'event-2' }, consent: true }),
    ).resolves.toMatchObject({ duplicate: true });
    expect(activities.create).toHaveBeenCalledTimes(1);
  });

  it('deduplicates concurrent retries using the persisted unique event identity', async () => {
    const { service, activities, events } = setup();
    activities.create.mockImplementation(async (event) => {
      if ([...events.values()].some((saved) => saved.eventId === event.eventId)) {
        throw Object.assign(new Error('duplicate key'), { code: 11000 });
      }
      const created = { _id: 'concurrent-event', ...event };
      events.set(event.eventId, created);
      return created;
    });
    const input = {
      eventId: 'concurrent-event-id',
      visitorId: 'visitor-concurrent',
      sessionId: 'session-concurrent',
      proof: 'a'.repeat(43),
      type: 'Homepage',
    };

    const results = await Promise.all([
      service.record({ input, consent: true }),
      service.record({ input, consent: true }),
    ]);

    expect(results.map((result) => result.duplicate).sort()).toEqual([false, true]);
    expect(events.size).toBe(1);
  });

  it('derives the approved score, cap, classification, and evidence only from Website activities', () => {
    const intent = deriveBuyingIntent([
      { source: 'Website', type: 'Homepage', occurredAt: 't1' },
      { source: 'Website', type: 'Product page', occurredAt: 't2' },
      { source: 'Website', type: 'Pricing page', occurredAt: 't3' },
      { source: 'Website', type: 'Brochure download', occurredAt: 't4' },
      { source: 'Website', type: 'Contact form', occurredAt: 't5' },
      { source: 'Website', type: 'Repeat visit', occurredAt: 't6' },
      { source: 'Website', type: 'Homepage', occurredAt: 't8' },
      { source: 'Website', type: 'Product page', occurredAt: 't9' },
      { source: 'Manual', type: 'Meeting', occurredAt: 't7' },
    ]);
    expect(intent).toMatchObject({ score: 100, classification: 'High' });
    expect(intent.evidence).toHaveLength(8);
    expect(
      deriveBuyingIntent([
        {
          source: 'Website',
          type: 'Product page',
          visitorKeyHash: 'v',
          sessionKeyHash: 's',
        },
        {
          source: 'Website',
          type: 'Product page',
          visitorKeyHash: 'v',
          sessionKeyHash: 's',
        },
      ]).score,
    ).toBe(10);
    expect(deriveBuyingIntent([{ source: 'Website', type: 'Product page' }])).toMatchObject({
      score: 10,
      classification: 'Low',
    });
  });

  it('applies every approved weight and the exact Medium and High threshold boundaries', () => {
    const signals = [
      ['Homepage', 5],
      ['Product page', 10],
      ['Pricing page', 20],
      ['Brochure download', 15],
      ['Contact form', 30],
      ['Repeat visit', 10],
    ];
    for (const [type, points] of signals) {
      expect(deriveBuyingIntent([{ source: 'Website', type }]).evidence[0].points).toBe(points);
    }
    const repeated = (type, count) =>
      Array.from({ length: count }, (_, index) => ({
        source: 'Website',
        type,
        _id: `${type}-${index}`,
      }));
    expect(deriveBuyingIntent(repeated('Product page', 3))).toMatchObject({
      score: 30,
      classification: 'Low',
    });
    expect(deriveBuyingIntent(repeated('Product page', 4))).toMatchObject({
      score: 40,
      classification: 'Medium',
    });
    expect(
      deriveBuyingIntent([...repeated('Product page', 6), ...repeated('Homepage', 1)]),
    ).toMatchObject({
      score: 65,
      classification: 'Medium',
    });
    expect(deriveBuyingIntent(repeated('Product page', 7))).toMatchObject({
      score: 70,
      classification: 'High',
    });
    expect(
      deriveBuyingIntent([...repeated('Contact form', 3), ...repeated('Pricing page', 1)]),
    ).toMatchObject({
      score: 100,
      classification: 'High',
    });
  });
});
