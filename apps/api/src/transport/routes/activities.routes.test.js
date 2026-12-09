import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  ActivityAccessDeniedError,
  ActivityValidationError,
} from '../../modules/activities/index.js';
import { createActivitiesRouter } from './activities.routes.js';

function appFor({ role = 'Sales Representative', activityError, activityResult } = {}) {
  const authRuntime = {
    auth: { authenticateAccessToken: vi.fn().mockResolvedValue({ userId: 'rep-1', role }) },
  };
  const activitiesRuntime = {
    list:
      role === 'Marketing Manager'
        ? vi.fn().mockRejectedValue(new ActivityAccessDeniedError())
        : vi.fn().mockResolvedValue({
            items: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
          }),
    create: activityError
      ? vi.fn().mockRejectedValue(activityError)
      : vi.fn().mockResolvedValue(activityResult),
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1', createActivitiesRouter({ authRuntime, activitiesRuntime }));
  return { app, activitiesRuntime };
}

describe('Activities routes', () => {
  it('returns the service authorization denial for Marketing Manager list access', async () => {
    const { app, activitiesRuntime } = appFor({ role: 'Marketing Manager' });
    const response = await request(app)
      .get('/api/v1/activities')
      .set('Authorization', 'Bearer valid');
    expect(response.status).toBe(403);
    expect(activitiesRuntime.list).toHaveBeenCalledWith(
      expect.objectContaining({ actor: expect.objectContaining({ role: 'Marketing Manager' }) }),
    );
  });

  it('rejects attempts to submit a Website source through manual activity creation', async () => {
    const { app, activitiesRuntime } = appFor();
    const response = await request(app)
      .post('/api/v1/activities')
      .set('Authorization', 'Bearer valid')
      .send({
        source: 'Website',
        companyId: '507f1f77bcf86cd799439011',
        type: 'Task',
        title: 'Injected source',
        dueAt: '2026-12-10T10:00:00Z',
      });
    expect(response.status).toBe(400);
    expect(activitiesRuntime.create).not.toHaveBeenCalled();
  });

  it('returns a client error for a Task without a due date', async () => {
    const { app, activitiesRuntime } = appFor({
      activityError: new ActivityValidationError('Tasks require a due date.'),
    });
    const response = await request(app)
      .post('/api/v1/activities')
      .set('Authorization', 'Bearer valid')
      .send({
        companyId: '507f1f77bcf86cd799439011',
        type: 'Task',
        title: 'Missing deadline',
      });
    expect(response.status).toBe(400);
    expect(activitiesRuntime.create).toHaveBeenCalledOnce();
  });
});
