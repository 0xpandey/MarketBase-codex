import { createNotificationsService } from '../application/notifications.js';
import { notificationRepository } from './notification.repository.js';

export function createNotificationsRuntime() {
  return createNotificationsService({
    notifications: notificationRepository,
  });
}
