import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createCorsMiddleware } from './cors.js';

function appFor() {
  const app = express();
  app.use(
    createCorsMiddleware({
      config: {
        NODE_ENV: 'development',
        CORS_ALLOWED_ORIGINS:
          'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174',
      },
    }),
  );
  app.post('/api/v1/demo-enquiries', (_request, response) =>
    response.status(202).json({ accepted: true }),
  );
  return app;
}

describe('CORS for local application origins', () => {
  it.each([
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5174',
  ])('allows the exact configured origin %s', async (origin) => {
    const response = await request(appFor())
      .post('/api/v1/demo-enquiries')
      .set('Origin', origin)
      .send({});

    expect(response.status).toBe(202);
    expect(response.headers['access-control-allow-origin']).toBe(origin);
    expect(response.headers.vary).toBe('Origin');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
  });

  it('supports JSON preflight for the ERP demo but denies an unlisted origin', async () => {
    const app = appFor();
    const preflight = await request(app)
      .options('/api/v1/demo-enquiries')
      .set('Origin', 'http://127.0.0.1:5174')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-headers']).toContain('Content-Type');

    const denied = await request(app)
      .post('/api/v1/demo-enquiries')
      .set('Origin', 'http://unlisted.example')
      .send({});
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    expect(denied.headers.vary).toBe('Origin');
  });

  it('varies responses by origin even when the request has no Origin header', async () => {
    const response = await request(appFor()).post('/api/v1/demo-enquiries').send({});

    expect(response.status).toBe(202);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
    expect(response.headers.vary).toBe('Origin');
  });
});
