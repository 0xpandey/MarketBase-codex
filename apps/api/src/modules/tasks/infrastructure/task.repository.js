import { TaskHistory } from './taskHistory.model.js';
import { TaskReminder } from './taskReminder.model.js';
import { Task } from './task.model.js';

export const taskRepository = Object.freeze({
  create: (record, session) => Task.create([record], { session }).then(([task]) => task),
  findById: (id, session) => {
    const query = Task.findById(id).lean();
    if (session) query.session(session);
    return query;
  },
  list: (filter, sort, skip, limit) => Task.find(filter).sort(sort).skip(skip).limit(limit).lean(),
  count: (filter) => Task.countDocuments(filter),
  update: ({ id, revision, changes, session }) =>
    Task.findOneAndUpdate(
      { _id: id, revision, status: { $in: ['To Do', 'In Progress'] } },
      { $set: changes, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean(),
  transition: ({ id, revision, status, at, session }) =>
    Task.findOneAndUpdate(
      { _id: id, revision, status: { $in: ['To Do', 'In Progress'] } },
      {
        $set:
          status === 'Completed'
            ? { status, completedAt: at }
            : status === 'Cancelled'
              ? { status, cancelledAt: at }
              : { status },
        $inc: { revision: 1 },
      },
      { returnDocument: 'after', runValidators: true, session },
    ).lean(),
  appendHistory: (event, session) => TaskHistory.create([event], { session }),
  history: (taskId) => TaskHistory.find({ taskId }).sort({ createdAt: 1, _id: 1 }).lean(),
  scheduleReminders: async ({ task, session }) => {
    await TaskReminder.create(
      [
        {
          taskId: task._id,
          reminderType: 'BEFORE_DUE',
          dueAt: task.dueAt,
          scheduledAt: new Date(task.dueAt.getTime() - 24 * 60 * 60 * 1000),
          state: 'SCHEDULED',
        },
        {
          taskId: task._id,
          reminderType: 'OVERDUE',
          dueAt: task.dueAt,
          scheduledAt: task.dueAt,
          state: 'SCHEDULED',
        },
      ],
      { session },
    );
  },
  cancelScheduledReminders: ({ taskId, session }) =>
    TaskReminder.updateMany(
      { taskId, state: 'SCHEDULED' },
      { $set: { state: 'CANCELLED' } },
      { session },
    ),
  dueReminders: (now, limit = 100) =>
    TaskReminder.find({ state: 'SCHEDULED', scheduledAt: { $lte: now } })
      .sort({ scheduledAt: 1, _id: 1 })
      .limit(limit)
      .lean(),
  claimReminder: ({ reminderId, now, session }) =>
    TaskReminder.findOneAndUpdate(
      { _id: reminderId, state: 'SCHEDULED', scheduledAt: { $lte: now } },
      { $set: { state: 'DELIVERED', deliveredAt: now } },
      { returnDocument: 'after', session },
    ).lean(),
  dashboardSummary: async ({ filter, now, from, to }) => {
    const [summary] = await Task.aggregate([
      { $match: filter },
      {
        $facet: {
          byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
          byPriority: [
            { $match: { status: { $in: ['To Do', 'In Progress'] } } },
            { $group: { _id: '$priority', count: { $sum: 1 } } },
            { $sort: { _id: 1 } },
          ],
          overdue: [
            { $match: { status: { $in: ['To Do', 'In Progress'] }, dueAt: { $lt: now } } },
            { $count: 'count' },
          ],
          upcoming: [
            { $match: { status: { $in: ['To Do', 'In Progress'] }, dueAt: { $gte: now } } },
            { $count: 'count' },
          ],
          createdInPeriod: [
            { $match: { createdAt: { $gte: from, $lt: to } } },
            { $count: 'count' },
          ],
          completedInPeriod: [
            { $match: { completedAt: { $gte: from, $lt: to } } },
            { $count: 'count' },
          ],
          byAssignee: [
            { $match: { status: { $in: ['To Do', 'In Progress'] } } },
            { $group: { _id: '$assignedToId', count: { $sum: 1 } } },
          ],
        },
      },
    ]);
    const byStatus = Object.fromEntries(summary.byStatus.map(({ _id, count }) => [_id, count]));
    const total = Object.values(byStatus).reduce((sum, count) => sum + count, 0);
    return {
      total,
      byStatus,
      byPriority: Object.fromEntries(summary.byPriority.map(({ _id, count }) => [_id, count])),
      overdue: summary.overdue[0]?.count ?? 0,
      upcoming: summary.upcoming[0]?.count ?? 0,
      createdInPeriod: summary.createdInPeriod[0]?.count ?? 0,
      completedInPeriod: summary.completedInPeriod[0]?.count ?? 0,
      byAssignee: summary.byAssignee.map(({ _id, count }) => ({
        assignedToId: String(_id),
        openTasks: count,
      })),
    };
  },
});
