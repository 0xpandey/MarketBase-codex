import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';

describe('API transport foundation', () => {
  const appLogger = { error: vi.fn(), info: vi.fn() };
  const databaseAdapter = {
    connect: vi.fn(),
    disconnect: vi.fn(),
    isReady: vi.fn(() => false),
  };
  const app = createApp({ databaseAdapter, appLogger });

  it('constructs an Express application without starting a listener or connecting to MongoDB', () => {
    expect(typeof app).toBe('function');
    expect(databaseAdapter.connect).not.toHaveBeenCalled();
  });

  it('reports liveness without database dependency and adds a request ID', async () => {
    const response = await request(app).get('/api/v1/health/live');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('reports dependency readiness separately from liveness', async () => {
    const response = await request(app).get('/api/v1/health/ready');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: 'not_ready' });
  });

  it('returns a safe 404 for unknown routes', async () => {
    const response = await request(app).get('/api/v1/missing');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.headers['x-request-id']).toBeTruthy();
  });

  it('classifies malformed request bodies as safe client errors', async () => {
    const response = await request(app)
      .post('/api/v1/health/live')
      .set('Content-Type', 'application/json')
      .send('{invalid json');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
  });
});
