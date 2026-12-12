export function createNotificationsService({ notifications, clock = () => new Date() }) {
  return Object.freeze({
    async list({ actor, page, limit }) {
      const [items, total] = await Promise.all([
        notifications.listForRecipient({ recipientUserId: actor.userId, page, limit }),
        notifications.countForRecipient(actor.userId),
      ]);
      return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
    },
    async markRead({ notificationId, actor }) {
      return notifications.markRead({ notificationId, recipientUserId: actor.userId, at: clock() });
    },
    async createReminder({ input, session }) {
      return notifications.create(input, session);
    },
    async createEvent({ input, session }) {
      return notifications.create(input, session);
    },
    async createTaskAssigned({ recipientUserId, taskId, title, session }) {
      return notifications.create(
        {
          recipientUserId,
          taskId,
          type: 'Task assigned',
          title: `Task assigned: ${title}`,
          idempotencyKey: `task-assigned:${String(taskId)}`,
        },
        session,
      );
    },
  });
}
