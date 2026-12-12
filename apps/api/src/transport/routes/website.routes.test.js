import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createWebsiteRouter } from './website.routes.js';

function setup(collectionEnabled = true) {
  const websiteEngagement = { record: vi.fn().mockResolvedValue({ duplicate: false }) };
  const app = express();
  app.use(express.json());
  app.use(
    '/api/v1/website',
    createWebsiteRouter({ activitiesRuntime: { websiteEngagement }, collectionEnabled }),
  );
  return { app, websiteEngagement };
}

describe('public website event endpoint', () => {
  it('accepts only strict eligible client events with tracking consent', async () => {
    const { app, websiteEngagement } = setup();
    const response = await request(app)
      .post('/api/v1/website/events')
      .send({
        eventId: '59e28db7-82a9-4a7d-9920-4d60fb850352',
        visitorId: '474b4606-6bfa-47c1-bfcc-dae5a5d97f36',
        sessionId: '0c8d8362-4e0d-4a2c-aac4-a26bb68ffb73',
        proof: 'a'.repeat(43),
        type: 'Product page',
        consent: true,
      });
    expect(response.status).toBe(202);
    expect(response.body).toEqual({ data: { accepted: true, duplicate: false } });
    expect(websiteEngagement.record).toHaveBeenCalledWith({
      input: expect.objectContaining({ type: 'Product page' }),
      consent: true,
    });
  });

  it('rejects malformed events, missing consent, client repeat scores, and CRM associations', async () => {
    const { app, websiteEngagement } = setup();
    const base = {
      eventId: '59e28db7-82a9-4a7d-9920-4d60fb850352',
      visitorId: '474b4606-6bfa-47c1-bfcc-dae5a5d97f36',
      sessionId: '0c8d8362-4e0d-4a2c-aac4-a26bb68ffb73',
      proof: 'a'.repeat(43),
      consent: true,
    };
    for (const body of [
      { ...base, type: 'Homepage', consent: false },
      { ...base, type: 'Repeat visit' },
      { ...base, type: 'Homepage', score: 100 },
      { ...base, type: 'Homepage', companyId: '507f1f77bcf86cd799439011' },
      { ...base, type: 'Contact form' },
    ]) {
      expect((await request(app).post('/api/v1/website/events').send(body)).status).toBe(400);
    }
    expect(websiteEngagement.record).not.toHaveBeenCalled();
  });

  it('returns a safe duplicate acknowledgement on retries', async () => {
    const { app, websiteEngagement } = setup();
    websiteEngagement.record.mockResolvedValue({ duplicate: true });
    const response = await request(app)
      .post('/api/v1/website/events')
      .send({
        eventId: '59e28db7-82a9-4a7d-9920-4d60fb850352',
        visitorId: '474b4606-6bfa-47c1-bfcc-dae5a5d97f36',
        sessionId: '0c8d8362-4e0d-4a2c-aac4-a26bb68ffb73',
        proof: 'a'.repeat(43),
        type: 'Homepage',
        consent: true,
      });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: { accepted: true, duplicate: true } });
  });

  it('disables public collection in production', async () => {
    const { app, websiteEngagement } = setup(false);
    const response = await request(app).post('/api/v1/website/events').send({
      eventId: '59e28db7-82a9-4a7d-9920-4d60fb850352',
      visitorId: '474b4606-6bfa-47c1-bfcc-dae5a5d97f36',
      sessionId: '0c8d8362-4e0d-4a2c-aac4-a26bb68ffb73',
      type: 'Homepage',
      consent: true,
    });
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('COLLECTION_DISABLED');
    expect(websiteEngagement.record).not.toHaveBeenCalled();
  });
});
