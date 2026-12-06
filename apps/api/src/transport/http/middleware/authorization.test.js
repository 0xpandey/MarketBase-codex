import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { requireRole } from './authorization.js';

describe('role authorization middleware', () => {
  it('returns 401 without a verified identity', async () => {
    const app = express();
    app.get('/admin', requireRole('Admin'), (_request, response) => response.sendStatus(204));
    const response = await request(app).get('/admin');
    expect(response.status).toBe(401);
  });

  it('returns 403 for a verified identity with the wrong role and allows the required role', async () => {
    const denied = vi.fn();
    const app = express();
    app.get(
      '/admin',
      (request, _response, next) => {
        request.auth = { userId: 'employee-id', role: request.get('x-role') };
        next();
      },
      requireRole('Admin', { onDenied: denied }),
      (_request, response) => response.sendStatus(204),
    );
    const employee = await request(app).get('/admin').set('x-role', 'Sales Manager');
    expect(employee.status).toBe(403);
    expect(denied).toHaveBeenCalledOnce();
    const admin = await request(app).get('/admin').set('x-role', 'Admin');
    expect(admin.status).toBe(204);
  });
});
