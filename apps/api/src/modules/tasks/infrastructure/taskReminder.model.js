import mongoose from 'mongoose';

const { Schema } = mongoose;
const schema = new Schema(
  {
    taskId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    reminderType: {
      type: String,
      enum: ['BEFORE_DUE', 'OVERDUE'],
      required: true,
      immutable: true,
    },
    dueAt: { type: Date, required: true, immutable: true },
    scheduledAt: { type: Date, required: true },
    state: {
      type: String,
      enum: ['SCHEDULED', 'DELIVERED', 'CANCELLED'],
      required: true,
      default: 'SCHEDULED',
    },
    deliveredAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);
schema.index(
  { taskId: 1, reminderType: 1, dueAt: 1 },
  { unique: true, name: 'task_reminder_dedupe' },
);
schema.index({ state: 1, scheduledAt: 1, _id: 1 });
export const TaskReminder = mongoose.models.TaskReminder ?? mongoose.model('TaskReminder', schema);
