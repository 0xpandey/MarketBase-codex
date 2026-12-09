import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createBuyingIntentRouter } from './buyingIntent.routes.js';

function setup(intent) {
  const activitiesRuntime = { intentForCompany: vi.fn().mockResolvedValue(intent) };
  const app = express();
  app.use(
    '/api/v1/companies',
    createBuyingIntentRouter({
      authRuntime: {
        auth: {
          authenticateAccessToken: vi
            .fn()
            .mockResolvedValue({ userId: 'user-1', role: 'Sales Manager' }),
        },
      },
      activitiesRuntime,
    }),
  );
  return { app, activitiesRuntime };
}

describe('Company buying intent endpoint', () => {
  it('returns explainable backend scoring', async () => {
    const intent = {
      known: true,
      score: 15,
      classification: 'Low',
      evidence: [{ type: 'Homepage', points: 5, occurredAt: '2026-12-09T00:00:00.000Z' }],
    };
    const { app, activitiesRuntime } = setup(intent);
    const response = await request(app)
      .get('/api/v1/companies/507f1f77bcf86cd799439011/buying-intent')
      .set('Authorization', 'Bearer token');
    expect(response.status).toBe(200);
    expect(response.body.data.intent).toEqual(intent);
    expect(activitiesRuntime.intentForCompany).toHaveBeenCalledWith({
      companyId: '507f1f77bcf86cd799439011',
      actor: { userId: 'user-1', role: 'Sales Manager' },
    });
  });

  it('keeps unobserved intent distinct from Low and hides inaccessible companies', async () => {
    const unknown = { known: false, score: null, classification: null, evidence: [] };
    const { app } = setup(unknown);
    const response = await request(app)
      .get('/api/v1/companies/507f1f77bcf86cd799439011/buying-intent')
      .set('Authorization', 'Bearer token');
    expect(response.status).toBe(200);
    expect(response.body.data.intent.classification).toBeNull();
    const inaccessible = setup(null);
    const missing = await request(inaccessible.app)
      .get('/api/v1/companies/507f1f77bcf86cd799439011/buying-intent')
      .set('Authorization', 'Bearer token');
    expect(missing.status).toBe(404);
  });

  it('rejects malformed company identifiers before querying intent', async () => {
    const { app, activitiesRuntime } = setup(null);
    const response = await request(app)
      .get('/api/v1/companies/bad/buying-intent')
      .set('Authorization', 'Bearer token');
    expect(response.status).toBe(400);
    expect(activitiesRuntime.intentForCompany).not.toHaveBeenCalled();
  });
});
