import mongoose from 'mongoose';

const { Schema } = mongoose;
const schema = new Schema(
  {
    taskId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    eventType: {
      type: String,
      enum: ['CREATED', 'UPDATED', 'COMPLETED', 'CANCELLED'],
      required: true,
      immutable: true,
    },
    performedById: { type: Schema.Types.ObjectId, required: true, immutable: true },
    changedFields: { type: [String], default: undefined, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { versionKey: false },
);
schema.index({ taskId: 1, createdAt: 1, _id: 1 });
export const TaskHistory = mongoose.models.TaskHistory ?? mongoose.model('TaskHistory', schema);
