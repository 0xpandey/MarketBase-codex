import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createPublicRateLimit } from './publicRateLimit.js';

describe('public rate limit', () => {
  it('blocks excess requests, reports retry time, and opens a new window', async () => {
    let now = 1_000;
    const limiter = createPublicRateLimit({ limit: 1, windowMs: 10_000, clock: () => now });
    const app = express();
    app.post('/public', limiter, (_request, response) => response.status(202).end());
    expect((await request(app).post('/public')).status).toBe(202);
    const limited = await request(app).post('/public');
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBe('10');
    now += 10_000;
    expect((await request(app).post('/public')).status).toBe(202);
  });
});
