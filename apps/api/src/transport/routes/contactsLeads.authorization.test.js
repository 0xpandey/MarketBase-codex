import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createContactsRouter } from './contacts.routes.js';
import { createLeadsRouter } from './leads.routes.js';

const authRuntime = {
  auth: {
    async authenticateAccessToken(token) {
      const [encodedRole, userId] = token.split('|');
      const role = Buffer.from(encodedRole, 'base64url').toString();
      return { role, userId };
    },
  },
};
const token = (role) => `${Buffer.from(role).toString('base64url')}|user-1`;

describe('Contacts and Leads role authorization', () => {
  it('denies Marketing Manager contact creation before calling the module', async () => {
    const contactsRuntime = { create: vi.fn() };
    const app = express();
    app.use(express.json());
    app.use('/api/v1', createContactsRouter({ authRuntime, contactsRuntime }));
    const response = await request(app)
      .post('/api/v1/companies/507f1f77bcf86cd799439011/contacts')
      .set('Authorization', `Bearer ${token('Marketing Manager')}`)
      .send({ name: 'Riya Mehta', email: 'riya@example.com' });
    expect(response.status).toBe(403);
    expect(contactsRuntime.create).not.toHaveBeenCalled();
  });

  it('denies Marketing Manager Lead list access with a safe forbidden response', async () => {
    const leadsRuntime = {
      list: vi.fn().mockRejectedValue(new TypeError('This action is not permitted.')),
    };
    const app = express();
    app.use(express.json());
    app.use('/api/v1/leads', createLeadsRouter({ authRuntime, leadsRuntime }));
    const response = await request(app)
      .get('/api/v1/leads')
      .set('Authorization', `Bearer ${token('Marketing Manager')}`);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });
});
