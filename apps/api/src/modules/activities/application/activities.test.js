import { describe, expect, it, vi } from 'vitest';
import {
  ActivityLifecycleConflictError,
  ActivityVersionConflictError,
  createActivitiesService,
} from './activities.js';

const actor = { userId: 'rep-1', role: 'Sales Representative' };
function setup(overrides = {}) {
  const company = { id: 'company-1', assignedRepId: 'rep-2', archivedAt: null };
  const contact = { _id: 'contact-1', companyId: 'company-1', archivedAt: null };
  const lead = { _id: 'lead-1', companyId: 'company-1', assignedRepId: 'rep-1' };
  const activities = {
    create: vi.fn(async (data) => ({ _id: 'activity-1', ...data })),
    find: vi.fn(),
    list: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
    update: vi.fn(),
    transition: vi.fn(),
    appendHistory: vi.fn(),
    history: vi.fn().mockResolvedValue([]),
  };
  const companies = {
    getAccessibleCompany: vi.fn(async () => company),
    listAccessibleCompanyIds: vi.fn().mockResolvedValue(['company-1']),
  };
  const contacts = { detail: vi.fn(async () => contact) };
  const leads = {
    detail: vi.fn(async () => lead),
    listAccessibleLeadIds: vi.fn().mockResolvedValue(['lead-1']),
  };
  const employeeDirectory = { isActiveSalesRepresentative: vi.fn().mockResolvedValue(true) };
  const service = createActivitiesService({
    activities,
    companies,
    contacts,
    leads,
    employeeDirectory,
    withTransaction: (work) => work({ session: true }),
    clock: () => new Date('2026-12-09T10:00:00Z'),
    ...overrides,
  });
  return {
    service,
    activities,
    companies,
    contacts,
    leads,
    employeeDirectory,
    company,
    contact,
    lead,
  };
}

describe('Activities service', () => {
  it('creates a self-assigned pending task with required due date and creation history', async () => {
    const { service, activities, employeeDirectory } = setup();
    const saved = await service.create({
      input: {
        companyId: 'company-1',
        type: 'Task',
        title: 'Follow up',
        dueAt: new Date('2026-12-10T10:00:00Z'),
      },
      actor,
    });
    expect(saved).toMatchObject({
      source: 'Manual',
      status: 'Pending',
      responsibleUserId: 'rep-1',
      revision: 1,
    });
    expect(employeeDirectory.isActiveSalesRepresentative).toHaveBeenCalledWith('rep-1');
    expect(activities.appendHistory).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'CREATED', performedById: 'rep-1' }),
      { session: true },
    );
  });

  it('logs calls, meetings, emails and notes as completed historical activities', async () => {
    const { service } = setup();
    for (const type of ['Call', 'Meeting', 'Email', 'Note']) {
      const result = await service.create({
        input: { companyId: 'company-1', type, title: `${type} record` },
        actor,
      });
      expect(result.status).toBe('Completed');
      expect(result.completedAt).toEqual(new Date('2026-12-09T10:00:00Z'));
      expect(result.completedById).toBe(actor.userId);
    }
  });

  it('rejects missing task due dates, inactive owners, and wrong-company associations', async () => {
    const missingDate = setup();
    await expect(
      missingDate.service.create({
        input: { companyId: 'company-1', type: 'Task', title: 'No due date' },
        actor,
      }),
    ).rejects.toThrow(/due date/i);
    const inactive = setup();
    inactive.employeeDirectory.isActiveSalesRepresentative.mockResolvedValue(false);
    await expect(
      inactive.service.create({
        input: { companyId: 'company-1', type: 'Task', title: 'Follow up', dueAt: new Date() },
        actor,
      }),
    ).rejects.toThrow(/active Sales Representative/i);
    const mismatch = setup();
    mismatch.contacts.detail.mockResolvedValue({
      _id: 'contact-1',
      companyId: 'company-elsewhere',
    });
    await expect(
      mismatch.service.create({
        input: { companyId: 'company-1', contactId: 'contact-1', type: 'Note', title: 'Mismatch' },
        actor,
      }),
    ).resolves.toBeNull();
  });

  it('rejects archived companies and prevents representatives from assigning another owner', async () => {
    const archived = setup();
    archived.company.archivedAt = new Date();
    await expect(
      archived.service.create({
        input: { companyId: 'company-1', type: 'Task', title: 'No', dueAt: new Date() },
        actor,
      }),
    ).resolves.toBeNull();
    const reassigned = setup();
    await expect(
      reassigned.service.create({
        input: { companyId: 'company-1', responsibleUserId: 'rep-2', type: 'Note', title: 'No' },
        actor,
      }),
    ).rejects.toThrow(/not permitted/i);
  });

  it('denies Marketing Manager access before querying activity rows', async () => {
    const { service, activities } = setup();
    await expect(
      service.list({
        query: { page: 1, limit: 20 },
        actor: { userId: 'marketing', role: 'Marketing Manager' },
      }),
    ).rejects.toThrow(/not permitted/i);
    expect(activities.list).not.toHaveBeenCalled();
  });

  it('applies accessible Company scope before representative list and count queries', async () => {
    const { service, activities, companies, leads } = setup();
    await service.list({ query: { page: 1, limit: 20, bucket: 'overdue' }, actor });
    expect(companies.listAccessibleCompanyIds).toHaveBeenCalledWith({ actor });
    expect(leads.listAccessibleLeadIds).toHaveBeenCalledWith({ actor });
    expect(activities.list.mock.calls[0][0]).toMatchObject({
      source: 'Manual',
      companyId: { $in: ['company-1'] },
      $or: [{ leadId: null }, { leadId: { $in: ['lead-1'] } }],
      status: 'Pending',
      dueAt: { $lt: new Date('2026-12-09T10:00:00Z') },
    });
    expect(activities.count.mock.calls[0][0]).toEqual(activities.list.mock.calls[0][0]);
  });

  it('does not reveal activities for inaccessible associated records', async () => {
    const scoped = setup();
    scoped.contacts.detail.mockResolvedValue(null);
    await scoped.service.list({
      query: { page: 1, limit: 20, contactId: 'private-contact' },
      actor,
    });
    expect(scoped.activities.list).not.toHaveBeenCalled();
    scoped.activities.find.mockResolvedValue({
      _id: 'activity-1',
      source: 'Manual',
      companyId: 'company-1',
      responsibleUserId: 'rep-1',
    });
    scoped.companies.getAccessibleCompany.mockResolvedValue(null);
    await expect(scoped.service.detail({ activityId: 'activity-1', actor })).resolves.toBeNull();
  });

  it('allows representatives to edit only their Pending manual activities with revision checks', async () => {
    const { service, activities } = setup();
    const current = {
      _id: 'activity-1',
      source: 'Manual',
      type: 'Task',
      status: 'Pending',
      companyId: 'company-1',
      responsibleUserId: 'rep-1',
      dueAt: new Date('2026-12-10'),
      revision: 3,
    };
    activities.find.mockResolvedValue(current);
    activities.update.mockResolvedValue({ ...current, title: 'Updated', revision: 4 });
    await service.update({
      activityId: 'activity-1',
      input: { expectedRevision: 3, title: 'Updated' },
      actor,
    });
    expect(activities.update).toHaveBeenCalledWith(
      'activity-1',
      3,
      { title: 'Updated' },
      { session: true },
    );
    expect(activities.appendHistory).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'UPDATED', changedFields: ['title'] }),
      { session: true },
    );
    activities.find.mockResolvedValue({ ...current, responsibleUserId: 'rep-2' });
    await expect(
      service.update({
        activityId: 'activity-1',
        input: { expectedRevision: 3, title: 'No' },
        actor,
      }),
    ).rejects.toThrow(/not permitted/i);
  });

  it('rejects stale edits and reports terminal lifecycle conflicts', async () => {
    const { service, activities } = setup();
    const current = {
      _id: 'activity-1',
      source: 'Manual',
      type: 'Task',
      status: 'Pending',
      companyId: 'company-1',
      responsibleUserId: 'rep-1',
      dueAt: new Date('2026-12-10T10:00:00Z'),
      revision: 3,
    };
    activities.find.mockResolvedValueOnce(current).mockResolvedValueOnce(current);
    activities.update.mockResolvedValue(null);
    await expect(
      service.update({
        activityId: 'activity-1',
        input: { expectedRevision: 2, title: 'Stale' },
        actor,
      }),
    ).rejects.toBeInstanceOf(ActivityVersionConflictError);
    activities.find.mockResolvedValue({ ...current, status: 'Completed' });
    await expect(
      service.update({
        activityId: 'activity-1',
        input: { expectedRevision: 3, title: 'Done' },
        actor,
      }),
    ).rejects.toBeInstanceOf(ActivityLifecycleConflictError);
  });

  it('records completion/cancellation actor and time once and keeps terminal states final', async () => {
    const { service, activities } = setup();
    const current = {
      _id: 'activity-1',
      source: 'Manual',
      type: 'Task',
      status: 'Pending',
      companyId: 'company-1',
      responsibleUserId: 'rep-1',
      revision: 1,
    };
    activities.find.mockResolvedValue(current);
    activities.transition.mockResolvedValue({ ...current, status: 'Completed', revision: 2 });
    await service.transition({
      activityId: 'activity-1',
      expectedRevision: 1,
      status: 'Completed',
      actor,
    });
    expect(activities.transition).toHaveBeenCalledWith(
      'activity-1',
      1,
      'Completed',
      'rep-1',
      new Date('2026-12-09T10:00:00Z'),
      { session: true },
    );
    expect(activities.appendHistory).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: 'COMPLETED' }),
      { session: true },
    );
    activities.find.mockResolvedValue({ ...current, status: 'Cancelled' });
    await expect(
      service.transition({
        activityId: 'activity-1',
        expectedRevision: 2,
        status: 'Completed',
        actor,
      }),
    ).rejects.toBeInstanceOf(ActivityLifecycleConflictError);
  });

  it('rejects website activity mutations through manual Activity commands', async () => {
    const { service, activities } = setup();
    activities.find.mockResolvedValue({
      _id: 'website-1',
      source: 'Website',
      companyId: 'company-1',
    });
    await expect(
      service.update({
        activityId: 'website-1',
        input: { expectedRevision: 1, title: 'No' },
        actor,
      }),
    ).resolves.toBeNull();
    expect(activities.update).not.toHaveBeenCalled();
  });
});
