const activeStatuses = ['To Do', 'In Progress'];
const asId = (value) => (value ? String(value) : null);

export class TaskAccessDeniedError extends Error {
  constructor() {
    super('This action is not permitted.');
    this.name = 'TaskAccessDeniedError';
  }
}
export class TaskVersionConflictError extends Error {
  constructor() {
    super('Task has changed. Refresh and try again.');
    this.name = 'TaskVersionConflictError';
  }
}
export class TaskValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TaskValidationError';
  }
}

export function createTasksService({
  tasks,
  companies,
  leads,
  campaigns,
  employeeDirectory,
  notifications,
  emitNotification,
  withTransaction,
  clock = () => new Date(),
}) {
  async function listFilter(actor) {
    if (actor.role === 'Admin') return {};
    if (actor.role === 'Sales Manager') {
      const reps = await employeeDirectory.listActiveSalesRepresentatives();
      return { assignedToId: { $in: reps.map((person) => person.id) } };
    }
    return { assignedToId: actor.userId };
  }

  async function visible(task, actor) {
    if (!task) return null;
    if (actor.role === 'Admin') return task;
    if (actor.role === 'Sales Manager') {
      const assigned = await employeeDirectory.getActiveEmployee(task.assignedToId);
      return assigned?.role === 'Sales Representative' ? task : null;
    }
    return String(task.assignedToId) === String(actor.userId) ? task : null;
  }

  async function project(task) {
    if (!task) return task;
    const [assignee] = await employeeDirectory.getTaskAssigneeProjections([task.assignedToId]);
    return {
      ...task,
      assignee: assignee
        ? { id: assignee.id, email: assignee.email, role: assignee.role, status: assignee.status }
        : null,
    };
  }

  async function related(input, actor) {
    let company = null;
    if (input.companyId) {
      company = await companies.getAccessibleCompany({ companyId: input.companyId, actor });
      if (!company || company.archivedAt) return false;
    }
    if (input.leadId) {
      if (actor.role === 'Marketing Manager') return false;
      const lead = await leads.detail({ leadId: input.leadId, actor });
      if (!lead || (input.companyId && String(lead.companyId) !== String(input.companyId)))
        return false;
      if (!company) {
        company = await companies.getAccessibleCompany({
          companyId: String(lead.companyId),
          actor,
        });
        if (!company) return false;
      }
    }
    if (input.campaignId) {
      if (!['Admin', 'Marketing Manager'].includes(actor.role)) return false;
      if (!(await campaigns.detail({ campaignId: input.campaignId, actor, page: 1, limit: 1 })))
        return false;
    }
    return true;
  }

  async function assignedUser(assignedToId, actor) {
    const user = await employeeDirectory.getActiveEmployee(assignedToId);
    if (!user) throw new TaskValidationError('Task assignee must be an active employee.');
    if (actor.role === 'Sales Manager' && user.role !== 'Sales Representative')
      throw new TaskAccessDeniedError();
    if (
      actor.role !== 'Admin' &&
      actor.role !== 'Sales Manager' &&
      String(assignedToId) !== String(actor.userId)
    )
      throw new TaskAccessDeniedError();
    return user;
  }

  async function canManage(task, actor, reassign = false) {
    if (actor.role === 'Admin') return true;
    if (actor.role === 'Sales Manager') {
      const assignee = await employeeDirectory.getActiveEmployee(task.assignedToId);
      return assignee?.role === 'Sales Representative';
    }
    if (reassign) return false;
    return String(task.assignedToId) === String(actor.userId);
  }

  return Object.freeze({
    async list({ query, actor }) {
      const filter = await listFilter(actor);
      if (query.status) filter.status = query.status;
      if (query.priority) filter.priority = query.priority;
      if (query.assignedToId) {
        if (actor.role === 'Admin') filter.assignedToId = query.assignedToId;
        else if (actor.role === 'Sales Manager') {
          const rep = await employeeDirectory.getActiveEmployee(query.assignedToId);
          if (rep?.role !== 'Sales Representative')
            return {
              items: [],
              pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 0 },
            };
          filter.assignedToId = query.assignedToId;
        } else if (String(query.assignedToId) !== String(actor.userId)) {
          throw new TaskAccessDeniedError();
        }
      }
      if (query.companyId) {
        if (!(await companies.getAccessibleCompany({ companyId: query.companyId, actor })))
          return {
            items: [],
            pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 0 },
          };
        filter.companyId = query.companyId;
      }
      if (query.leadId) {
        if (
          actor.role === 'Marketing Manager' ||
          !(await leads.detail({ leadId: query.leadId, actor }))
        )
          return {
            items: [],
            pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 0 },
          };
        filter.leadId = query.leadId;
      }
      if (query.campaignId) {
        if (
          !['Admin', 'Marketing Manager'].includes(actor.role) ||
          !(await campaigns.detail({ campaignId: query.campaignId, actor, page: 1, limit: 1 }))
        )
          return {
            items: [],
            pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 0 },
          };
        filter.campaignId = query.campaignId;
      }
      if (query.bucket === 'upcoming')
        Object.assign(filter, { status: { $in: activeStatuses }, dueAt: { $gte: clock() } });
      if (query.bucket === 'overdue')
        Object.assign(filter, { status: { $in: activeStatuses }, dueAt: { $lt: clock() } });
      if (query.bucket === 'completed') filter.status = 'Completed';
      if (query.bucket === 'cancelled') filter.status = 'Cancelled';
      const sort = { [query.sortBy]: query.sortOrder === 'asc' ? 1 : -1, _id: 1 };
      const [items, total] = await Promise.all([
        tasks.list(filter, sort, (query.page - 1) * query.limit, query.limit),
        tasks.count(filter),
      ]);
      return {
        items: await Promise.all(items.map(project)),
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit),
        },
      };
    },
    async dashboardSummary({ actor, from, to, now = clock() }) {
      if (
        !['Admin', 'Sales Manager', 'Sales Representative', 'Marketing Manager'].includes(
          actor.role,
        )
      )
        throw new TaskAccessDeniedError();
      const filter = await listFilter(actor);
      const summary = await tasks.dashboardSummary({ filter, now, from, to });
      if (actor.role === 'Admin' || actor.role === 'Sales Manager') {
        const projections = await employeeDirectory.getTaskAssigneeProjections(
          summary.byAssignee.map((item) => item.assignedToId),
        );
        const byId = new Map(projections.map((item) => [item.id, item]));
        summary.byAssignee = summary.byAssignee.map((item) => ({
          ...item,
          assignee: byId.get(item.assignedToId)
            ? { email: byId.get(item.assignedToId).email, role: byId.get(item.assignedToId).role }
            : null,
        }));
      }
      return summary;
    },
    async create({ input, actor }) {
      if (actor.role === 'Sales Representative' || actor.role === 'Marketing Manager') {
        if (String(input.assignedToId) !== String(actor.userId)) throw new TaskAccessDeniedError();
      }
      await assignedUser(input.assignedToId, actor);
      if (!(await related(input, actor))) return null;
      const at = clock();
      const result = await withTransaction(async (session) => {
        const task = await tasks.create(
          { ...input, createdById: actor.userId, revision: 1 },
          session,
        );
        await tasks.appendHistory(
          { taskId: task._id, eventType: 'CREATED', performedById: actor.userId, createdAt: at },
          session,
        );
        await tasks.scheduleReminders({ task, session });
        let notification = null;
        if (String(task.assignedToId) !== String(actor.userId)) {
          notification = await notifications.createTaskAssigned({
            recipientUserId: task.assignedToId,
            taskId: task._id,
            title: task.title,
            session,
          });
        }
        return { task: await project(task), notification };
      });
      if (result.notification)
        emitNotification?.(String(result.notification.recipientUserId), result.notification);
      return result.task;
    },
    async detail({ taskId, actor }) {
      const task = await visible(await tasks.findById(taskId), actor);
      return task ? { ...(await project(task)), history: await tasks.history(taskId) } : null;
    },
    async update({ taskId, input, actor }) {
      const current = await visible(await tasks.findById(taskId), actor);
      if (!current) return null;
      if (!activeStatuses.includes(current.status)) throw new TaskVersionConflictError();
      const reassignment =
        input.assignedToId && String(input.assignedToId) !== String(current.assignedToId);
      if (!(await canManage(current, actor, reassignment))) throw new TaskAccessDeniedError();
      const changes = { ...input };
      delete changes.expectedRevision;
      if (changes.assignedToId) await assignedUser(changes.assignedToId, actor);
      const nextContext = {
        companyId: Object.hasOwn(changes, 'companyId')
          ? changes.companyId
          : asId(current.companyId),
        leadId: Object.hasOwn(changes, 'leadId') ? changes.leadId : asId(current.leadId),
        campaignId: Object.hasOwn(changes, 'campaignId')
          ? changes.campaignId
          : asId(current.campaignId),
      };
      if (!(await related(nextContext, actor))) return null;
      return withTransaction(async (session) => {
        const updated = await tasks.update({
          id: taskId,
          revision: input.expectedRevision,
          changes,
          session,
        });
        if (!updated) throw new TaskVersionConflictError();
        if (changes.dueAt) {
          await tasks.cancelScheduledReminders({ taskId, session });
          await tasks.scheduleReminders({ task: updated, session });
        }
        await tasks.appendHistory(
          {
            taskId,
            eventType: 'UPDATED',
            performedById: actor.userId,
            changedFields: Object.keys(changes),
            createdAt: clock(),
          },
          session,
        );
        return project(updated);
      });
    },
    async transition({ taskId, expectedRevision, status, actor }) {
      const current = await visible(await tasks.findById(taskId), actor);
      if (!current) return null;
      if (!(await canManage(current, actor))) throw new TaskAccessDeniedError();
      if (!activeStatuses.includes(current.status)) throw new TaskVersionConflictError();
      return withTransaction(async (session) => {
        const at = clock();
        const updated = await tasks.transition({
          id: taskId,
          revision: expectedRevision,
          status,
          at,
          session,
        });
        if (!updated) throw new TaskVersionConflictError();
        await tasks.cancelScheduledReminders({ taskId, session });
        await tasks.appendHistory(
          { taskId, eventType: status.toUpperCase(), performedById: actor.userId, createdAt: at },
          session,
        );
        return project(updated);
      });
    },
    async dueReminders({ now = clock(), limit }) {
      return tasks.dueReminders(now, limit);
    },
    async deliverReminder({ reminderId, now = clock(), session }) {
      return tasks.claimReminder({ reminderId, now, session });
    },
    async taskForReminder(taskId, session) {
      return tasks.findById(taskId, session);
    },
    async runReminderSweep({
      notifications,
      emitNotification,
      now = clock(),
      withTransaction: transact = withTransaction,
    }) {
      const due = await tasks.dueReminders(now, 100);
      let delivered = 0;
      for (const reminder of due) {
        const notification = await transact(async (session) => {
          const claimed = await tasks.claimReminder({ reminderId: reminder._id, now, session });
          if (!claimed) return null;
          const task = await tasks.findById(claimed.taskId, session);
          if (
            !task ||
            !activeStatuses.includes(task.status) ||
            task.dueAt.getTime() !== claimed.dueAt.getTime()
          )
            return null;
          return notifications.createReminder(
            {
              recipientUserId: task.assignedToId,
              type: claimed.reminderType === 'OVERDUE' ? 'Task overdue' : 'Task reminder',
              title:
                claimed.reminderType === 'OVERDUE'
                  ? `Task overdue: ${task.title}`
                  : `Task due soon: ${task.title}`,
              taskId: task._id,
              idempotencyKey: `task-reminder:${String(claimed._id)}`,
            },
            session,
          );
        });
        if (notification) {
          delivered += 1;
          emitNotification?.(String(notification.recipientUserId), notification);
        }
      }
      return delivered;
    },
  });
}
