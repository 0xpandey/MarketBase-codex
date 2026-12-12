import { describe, expect, it } from 'vitest';
import { Task } from './task.model.js';

describe('Task persistence defaults', () => {
  it('uses Medium priority and To Do for a new task', () => {
    const task = new Task({
      title: 'Call back',
      assignedToId: '507f1f77bcf86cd799439011',
      createdById: '507f1f77bcf86cd799439012',
      dueAt: new Date('2030-01-01T00:00:00Z'),
    });
    expect(task.priority).toBe('Medium');
    expect(task.status).toBe('To Do');
  });
});
