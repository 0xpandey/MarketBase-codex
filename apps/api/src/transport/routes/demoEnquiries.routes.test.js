import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createDemoEnquiriesRouter } from './demoEnquiries.routes.js';

function setup(collectionEnabled = true) {
  const demoEnquiriesRuntime = {
    submit: vi.fn().mockResolvedValue({ id: 'enquiry-id', duplicate: false }),
  };
  const app = express();
  app.use(express.json());
  app.use(
    '/api/v1/demo-enquiries',
    createDemoEnquiriesRouter({
      authRuntime: { auth: { authenticateAccessToken: vi.fn() } },
      demoEnquiriesRuntime,
      collectionEnabled,
    }),
  );
  return { app, demoEnquiriesRuntime };
}

const validBody = {
  submissionId: '59e28db7-82a9-4a7d-9920-4d60fb850352',
  name: 'Asha Mehta',
  businessEmail: 'asha@example.com',
  companyName: 'North Star Jewellers',
  trackingConsent: false,
};

describe('public demo enquiry endpoint', () => {
  it('accepts an enquiry without tracking consent and returns no personal data', async () => {
    const { app, demoEnquiriesRuntime } = setup();
    const response = await request(app).post('/api/v1/demo-enquiries').send(validBody);
    expect(response.status).toBe(202);
    expect(response.body).toEqual({ data: { accepted: true, duplicate: false } });
    expect(JSON.stringify(response.body)).not.toContain('asha@example.com');
    expect(demoEnquiriesRuntime.submit).toHaveBeenCalledWith({
      input: expect.objectContaining({ trackingConsent: false }),
    });
  });

  it('requires visitor/session identifiers when consent is true', async () => {
    const { app, demoEnquiriesRuntime } = setup();
    const response = await request(app)
      .post('/api/v1/demo-enquiries')
      .send({ ...validBody, trackingConsent: true });
    expect(response.status).toBe(400);
    expect(demoEnquiriesRuntime.submit).not.toHaveBeenCalled();
  });

  it('disables public enquiry collection in production', async () => {
    const { app, demoEnquiriesRuntime } = setup(false);
    const response = await request(app).post('/api/v1/demo-enquiries').send(validBody);
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('COLLECTION_DISABLED');
    expect(demoEnquiriesRuntime.submit).not.toHaveBeenCalled();
  });
});
