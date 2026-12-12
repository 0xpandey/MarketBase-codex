import { describe, expect, it } from 'vitest';
import { Notification } from './notification.model.js';

describe('notification persistence constraints', () => {
  it('enforces a unique idempotency key for persistent event delivery', () => {
    const uniqueIndex = Notification.schema
      .indexes()
      .find(([, options]) => options.name === 'notification_idempotency_unique');
    expect(uniqueIndex).toEqual([{ idempotencyKey: 1 }, expect.objectContaining({ unique: true })]);
  });
});
