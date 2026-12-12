import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../../../config/env.js';
import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';
import { createEmployeeDirectory } from '../../identity/application/employeeDirectory.js';
import { userRepository } from '../../identity/infrastructure/user.repository.js';
import { User } from '../../identity/infrastructure/user.model.js';
import { createLeadsService } from '../application/leads.js';
import { Lead } from './lead.model.js';
import { LeadHistory } from './leadHistory.model.js';
import { Notification } from '../../notifications/infrastructure/notification.model.js';
import { createNotificationsRuntime } from '../../notifications/infrastructure/runtime.js';

const testUri = new URL(env.MONGODB_URI);
testUri.pathname = `/mp_lead_convert_notice_${randomUUID().slice(0, 12)}`;

describe('Lead conversion notification persistence', () => {
  const managerIds = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
  const inactiveManagerId = new mongoose.Types.ObjectId();
  const representativeId = new mongoose.Types.ObjectId();
  const leadId = new mongoose.Types.ObjectId();
  const emitNotification = vi.fn();
  let service;

  beforeAll(async () => {
    await mongoose.connect(testUri.toString(), { serverSelectionTimeoutMS: 3000 });
    await Promise.all([User.init(), Lead.init(), LeadHistory.init(), Notification.init()]);
    await User.create([
      ...managerIds.map((id, index) => {
        const email = `manager-${index}-${randomUUID()}@example.test`;
        return {
          _id: id,
          email,
          normalizedEmail: email,
          passwordHash: 'test-only',
          role: 'Sales Manager',
          status: 'active',
          mfa: { status: 'notEnabled' },
        };
      }),
      (() => {
        const email = `inactive-${randomUUID()}@example.test`;
        return {
          _id: inactiveManagerId,
          email,
          normalizedEmail: email,
          passwordHash: 'test-only',
          role: 'Sales Manager',
          status: 'deactivated',
          mfa: { status: 'notEnabled' },
        };
      })(),
      (() => {
        const email = `rep-${randomUUID()}@example.test`;
        return {
          _id: representativeId,
          email,
          normalizedEmail: email,
          passwordHash: 'test-only',
          role: 'Sales Representative',
          status: 'active',
          mfa: { status: 'notEnabled' },
        };
      })(),
    ]);
    await Lead.create({
      _id: leadId,
      companyId: new mongoose.Types.ObjectId(),
      primaryContactId: new mongoose.Types.ObjectId(),
      assignedRepId: representativeId,
      source: 'Referral',
      stage: 'Qualified',
      revision: 1,
    });
    service = createLeadsService({
      leads: {
        find: (id) => Lead.findById(id).lean(),
        transition: (id, revision, stage, session) =>
          Lead.findOneAndUpdate(
            { _id: id, revision, stage: { $nin: ['Converted', 'Lost'] } },
            { $set: { stage }, $inc: { revision: 1 } },
            { returnDocument: 'after', runValidators: true, session },
          ).lean(),
        appendHistory: (entry, session) => LeadHistory.create([entry], { session }),
      },
      companies: {},
      contacts: {},
      employeeDirectory: createEmployeeDirectory({ users: userRepository }),
      notifications: createNotificationsRuntime(),
      emitNotification,
      withTransaction: withDatabaseTransaction,
    });
  });

  afterAll(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  it('notifies only active Sales Managers once after the committed conversion', async () => {
    const result = await service.transition({
      leadId,
      stage: 'Converted',
      expectedRevision: 1,
      reason: 'Won',
      actor: { userId: representativeId, role: 'Sales Representative' },
    });
    const storedNotifications = await Notification.find({ leadId })
      .sort({ recipientUserId: 1 })
      .lean();
    const storedLead = await Lead.findById(leadId).lean();
    const storedHistory = await LeadHistory.find({ leadId }).lean();

    expect(result.stage).toBe('Converted');
    expect(storedLead.stage).toBe('Converted');
    expect(storedHistory).toHaveLength(1);
    expect(storedNotifications).toHaveLength(2);
    expect(
      storedNotifications.map(({ recipientUserId }) => String(recipientUserId)).sort(),
    ).toEqual(managerIds.map(String).sort());
    expect(storedNotifications.every((item) => item.type === 'Lead converted')).toBe(true);
    expect(emitNotification).toHaveBeenCalledTimes(2);

    await expect(
      service.transition({
        leadId,
        stage: 'Converted',
        expectedRevision: 1,
        reason: 'Retry',
        actor: { userId: representativeId, role: 'Sales Representative' },
      }),
    ).rejects.toThrow(/terminal/i);
    expect(await Notification.countDocuments({ leadId })).toBe(2);
    expect(emitNotification).toHaveBeenCalledTimes(2);
  });
});
