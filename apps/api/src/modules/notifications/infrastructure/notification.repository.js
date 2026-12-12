import { Notification } from './notification.model.js';

export const notificationRepository = Object.freeze({
  create: (record, session) => Notification.create([record], { session }).then(([item]) => item),
  listForRecipient: ({ recipientUserId, page, limit }) =>
    Notification.find({ recipientUserId })
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  countForRecipient: (recipientUserId) => Notification.countDocuments({ recipientUserId }),
  markRead: ({ notificationId, recipientUserId, at }) =>
    Notification.findOneAndUpdate(
      { _id: notificationId, recipientUserId },
      { $set: { readAt: at } },
      { returnDocument: 'after' },
    ).lean(),
});
