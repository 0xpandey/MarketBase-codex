import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';
import { createTasksService } from '../application/tasks.js';
import { taskRepository } from './task.repository.js';

export function createTasksRuntime({
  companiesRuntime,
  leadsRuntime,
  campaignsRuntime,
  employeeDirectory,
  notificationsRuntime,
  emitNotification,
}) {
  const service = createTasksService({
    tasks: taskRepository,
    companies: companiesRuntime,
    leads: leadsRuntime,
    campaigns: campaignsRuntime,
    employeeDirectory,
    notifications: notificationsRuntime,
    emitNotification,
    withTransaction: withDatabaseTransaction,
  });
  return Object.freeze({
    ...service,
    notificationsRuntime,
    runReminderSweep: (options = {}) =>
      service.runReminderSweep({ notifications: notificationsRuntime, ...options }),
  });
}
