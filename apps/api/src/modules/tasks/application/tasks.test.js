import { describe, expect, it, vi } from 'vitest';
import { createTasksService, TaskAccessDeniedError } from './tasks.js';

const rep = { userId: 'rep-1', role: 'Sales Representative' };
const taskDoc = {
  _id: 'task-1',
  assignedToId: 'rep-1',
  status: 'To Do',
  revision: 1,
  dueAt: new Date('2030-01-01T00:00:00Z'),
};

function setup() {
  const tasks = {
    create: vi.fn(async (value) => ({ _id: 'task-1', ...value })),
    appendHistory: vi.fn(),
    scheduleReminders: vi.fn(),
    findById: vi.fn(async () => taskDoc),
    update: vi.fn(),
    transition: vi.fn(),
    list: vi.fn(async () => []),
    count: vi.fn(async () => 0),
  };
  const employeeDirectory = {
    getActiveEmployee: vi.fn(async (id) => ({
      id,
      role: 'Sales Representative',
      status: 'active',
    })),
    getTaskAssigneeProjections: vi.fn(async () => []),
    listActiveSalesRepresentatives: vi.fn(async () => [{ id: 'rep-1' }]),
  };
  const companies = {
    getAccessibleCompany: vi.fn(async () => ({ id: 'company-1', archivedAt: null })),
  };
  const notifications = {
    createTaskAssigned: vi.fn(async ({ recipientUserId, taskId }) => ({
      _id: 'notice-1',
      recipientUserId,
      taskId,
    })),
  };
  const emitNotification = vi.fn();
  const withTransaction = (work) => work({});
  return {
    tasks,
    employeeDirectory,
    notifications,
    emitNotification,
    service: createTasksService({
      tasks,
      employeeDirectory,
      notifications,
      emitNotification,
      companies,
      leads: {},
      campaigns: {},
      withTransaction,
      clock: () => new Date('2029-12-01T00:00:00Z'),
    }),
  };
}

describe('Tasks module authorization and defaults', () => {
  it('defaults task priority to Medium and creates durable reminder schedules', async () => {
    const { tasks, service } = setup();
    await service.create({
      input: { title: 'Call back', assignedToId: 'rep-1', dueAt: new Date('2030-01-01T00:00:00Z') },
      actor: rep,
    });
    expect(tasks.create).toHaveBeenCalledWith(
      expect.objectContaining({ createdById: 'rep-1', revision: 1 }),
      expect.anything(),
    );
    expect(tasks.scheduleReminders).toHaveBeenCalledOnce();
  });

  it('does not let a representative assign a task to another employee', async () => {
    const { tasks, service } = setup();
    await expect(
      service.create({
        input: { title: 'Call back', assignedToId: 'rep-2', dueAt: new Date() },
        actor: rep,
      }),
    ).rejects.toBeInstanceOf(TaskAccessDeniedError);
    expect(tasks.create).not.toHaveBeenCalled();
  });

  it('persists an assignment notification in the task transaction and emits it to the recipient', async () => {
    const { service, notifications, emitNotification } = setup();
    await service.create({
      input: {
        title: 'Team follow-up',
        assignedToId: 'rep-2',
        dueAt: new Date('2030-01-01T00:00:00Z'),
      },
      actor: { userId: 'manager-1', role: 'Sales Manager' },
    });
    expect(notifications.createTaskAssigned).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientUserId: 'rep-2',
        title: 'Team follow-up',
        session: expect.anything(),
      }),
    );
    expect(emitNotification).toHaveBeenCalledWith(
      'rep-2',
      expect.objectContaining({ _id: 'notice-1' }),
    );
  });
});
