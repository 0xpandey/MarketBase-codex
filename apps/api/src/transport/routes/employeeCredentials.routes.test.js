import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { registerErrorHandlers, registerMiddleware } from '../../app/registerMiddleware.js';
import { createAccountRecoveryRouter } from './accountRecovery.routes.js';
import { createUsersRouter } from './users.routes.js';
import { createPublicCredentialRateLimiter } from '../../modules/identity/application/publicCredentialRateLimiter.js';
import { InvitationInvalidError } from '../../modules/identity/application/employeeCredentialErrors.js';

function makeApp({ role = 'Admin', overrides = {} } = {}) {
  const authRuntime = {
    auth: {
      authenticateAccessToken: vi.fn().mockResolvedValue({
        userId: '65f000000000000000000010',
        sessionId: '65f000000000000000000011',
        role,
      }),
    },
    employeeCredentials: {
      inviteEmployee: vi.fn().mockResolvedValue({
        user: {
          id: '65f000000000000000000001',
          email: 'rep@example.com',
          role: 'Sales Representative',
          status: 'pendingActivation',
        },
        invitationToken: 'one-time-invitation-value',
        expiresAt: new Date('2026-01-02T03:04:05.000Z'),
      }),
      initiatePasswordReset: vi.fn().mockResolvedValue({
        resetToken: 'one-time-reset-value',
        expiresAt: new Date('2026-01-02T03:04:05.000Z'),
      }),
      acceptInvitation: vi.fn().mockResolvedValue({
        user: {
          id: '65f000000000000000000001',
          email: 'rep@example.com',
          role: 'Sales Representative',
          status: 'active',
        },
      }),
      completePasswordReset: vi.fn().mockResolvedValue({ completed: true }),
    },
    employeeDirectory: {
      listEmployees: vi.fn().mockResolvedValue([
        {
          id: 'user-id',
          email: 'rep@example.com',
          role: 'Sales Representative',
          status: 'active',
        },
      ]),
    },
    recordAdminActionDenied: vi.fn().mockResolvedValue(undefined),
    publicCredentialRateLimiter: createPublicCredentialRateLimiter({
      keyForToken: (token) => token,
      keyForIp: (ip) => ip,
    }),
    ...overrides,
  };
  const appLogger = { error: vi.fn() };
  const app = express();
  registerMiddleware(app, { config: { NODE_ENV: 'test' } });
  app.use('/api/v1/users', createUsersRouter({ authRuntime }));
  app.use('/api/v1/auth', createAccountRecoveryRouter({ authRuntime }));
  registerErrorHandlers(app, { appLogger });
  return { app, authRuntime };
}

describe('employee invitation and password recovery routes', () => {
  it('lists safe employee fields for Admins and denies other roles', async () => {
    const { app, authRuntime } = makeApp();
    const response = await request(app)
      .get('/api/v1/users')
      .set('Authorization', 'Bearer test-access');
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data.employees[0]).toEqual({
      id: 'user-id',
      email: 'rep@example.com',
      role: 'Sales Representative',
      status: 'active',
    });
    const denied = makeApp({ role: 'Sales Manager' });
    expect(
      (await request(denied.app).get('/api/v1/users').set('Authorization', 'Bearer test-access'))
        .status,
    ).toBe(403);
    expect(denied.authRuntime.employeeDirectory.listEmployees).not.toHaveBeenCalled();
    expect(authRuntime.employeeDirectory.listEmployees).toHaveBeenCalledOnce();
  });

  it('requires current Admin authentication and returns the invitation token once without caching', async () => {
    const { app, authRuntime } = makeApp();
    const response = await request(app)
      .post('/api/v1/users')
      .set('Authorization', 'Bearer test-access')
      .send({ email: 'rep@example.com', role: 'Sales Representative' });
    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data).toMatchObject({
      user: { email: 'rep@example.com', status: 'pendingActivation' },
      invitationToken: 'one-time-invitation-value',
    });
    expect(response.body.data.user).not.toHaveProperty('passwordHash');
    expect(authRuntime.employeeCredentials.inviteEmployee).toHaveBeenCalledWith({
      actor: expect.objectContaining({ role: 'Admin' }),
      email: 'rep@example.com',
      role: 'Sales Representative',
    });
  });

  it('rejects non-Admin invitation and reset initiation attempts', async () => {
    const { app, authRuntime } = makeApp({ role: 'Sales Manager' });
    const invitation = await request(app)
      .post('/api/v1/users')
      .set('Authorization', 'Bearer test-access')
      .send({ email: 'rep@example.com', role: 'Sales Representative' });
    expect(invitation.status).toBe(403);
    expect(authRuntime.employeeCredentials.inviteEmployee).not.toHaveBeenCalled();

    const reset = await request(app)
      .post('/api/v1/users/65f000000000000000000001/password-resets')
      .set('Authorization', 'Bearer test-access')
      .send({});
    expect(reset.status).toBe(403);
    expect(authRuntime.employeeCredentials.initiatePasswordReset).not.toHaveBeenCalled();
    expect(authRuntime.recordAdminActionDenied).toHaveBeenCalledTimes(2);
  });

  it('creates a protected reset token response and does not include tokens in completion responses', async () => {
    const { app } = makeApp();
    const initiated = await request(app)
      .post('/api/v1/users/65f000000000000000000001/password-resets')
      .set('Authorization', 'Bearer test-access')
      .send({});
    expect(initiated.status).toBe(201);
    expect(initiated.headers['cache-control']).toBe('no-store');
    expect(initiated.body.data.resetToken).toBe('one-time-reset-value');

    const accepted = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: 'invitation-token', password: 'A strong passphrase 2026' });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.user.role).toBe('Sales Representative');
    expect(accepted.body.data.user).not.toHaveProperty('passwordHash');
    expect(accepted.body).not.toHaveProperty('data.accessToken');

    const completed = await request(app)
      .post('/api/v1/auth/password-resets/complete')
      .send({ token: 'reset-token', password: 'A reset passphrase 2026' });
    expect(completed.status).toBe(200);
    expect(completed.body).toEqual({ data: { completed: true } });
    expect(completed.headers['cache-control']).toBe('no-store');
  });

  it('rejects access when no authenticated token is provided', async () => {
    const { app, authRuntime } = makeApp();
    const response = await request(app).post('/api/v1/users').send({
      email: 'rep@example.com',
      role: 'Sales Representative',
    });
    expect(response.status).toBe(401);
    expect(authRuntime.employeeCredentials.inviteEmployee).not.toHaveBeenCalled();
    expect(authRuntime.recordAdminActionDenied).toHaveBeenCalledWith({ action: 'employee.invite' });
  });

  it('rejects unsupported invitation fields instead of ignoring privilege-bearing input', async () => {
    const { app, authRuntime } = makeApp();
    const response = await request(app)
      .post('/api/v1/users')
      .set('Authorization', 'Bearer test-access')
      .send({ email: 'rep@example.com', role: 'Sales Representative', status: 'active' });
    expect(response.status).toBe(400);
    expect(authRuntime.employeeCredentials.inviteEmployee).not.toHaveBeenCalled();
  });

  it('does not expose account lifecycle or role-change operations through alternate methods', async () => {
    const { app } = makeApp();
    for (const method of ['get', 'put', 'patch', 'delete']) {
      const response = await request(app)[method]('/api/v1/users/65f000000000000000000001');
      expect(response.status).toBe(404);
    }
  });

  it('applies the configured token and shared-IP thresholds to public invitation attempts', async () => {
    const { app, authRuntime } = makeApp();
    authRuntime.employeeCredentials.acceptInvitation.mockRejectedValue(
      new InvitationInvalidError(),
    );
    for (let index = 0; index < 10; index++) {
      const response = await request(app)
        .post('/api/v1/auth/invitations/accept')
        .send({ token: 'same-invitation-token', password: 'A strong passphrase 2026' });
      expect(response.status).toBe(400);
    }
    const tokenLimited = await request(app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: 'same-invitation-token', password: 'A strong passphrase 2026' });
    expect(tokenLimited.status).toBe(429);
    expect(authRuntime.employeeCredentials.acceptInvitation).toHaveBeenCalledTimes(10);

    const ipApp = makeApp();
    ipApp.authRuntime.employeeCredentials.acceptInvitation.mockRejectedValue(
      new InvitationInvalidError(),
    );
    for (let index = 0; index < 30; index++) {
      const response = await request(ipApp.app)
        .post('/api/v1/auth/invitations/accept')
        .send({ token: `different-token-${index}`, password: 'A strong passphrase 2026' });
      expect(response.status).toBe(400);
    }
    const ipLimited = await request(ipApp.app)
      .post('/api/v1/auth/invitations/accept')
      .send({ token: 'different-token-31', password: 'A strong passphrase 2026' });
    expect(ipLimited.status).toBe(429);
    expect(ipLimited.headers['retry-after']).toBeTruthy();
    expect(ipApp.authRuntime.employeeCredentials.acceptInvitation).toHaveBeenCalledTimes(30);
  });
});
