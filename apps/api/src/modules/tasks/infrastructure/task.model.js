import mongoose from 'mongoose';

const { Schema } = mongoose;
const schema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 5000, default: '' },
    status: {
      type: String,
      enum: ['To Do', 'In Progress', 'Completed', 'Cancelled'],
      required: true,
      default: 'To Do',
    },
    priority: { type: String, enum: ['Low', 'Medium', 'High'], required: true, default: 'Medium' },
    assignedToId: { type: Schema.Types.ObjectId, required: true, index: true },
    createdById: { type: Schema.Types.ObjectId, required: true, immutable: true },
    companyId: { type: Schema.Types.ObjectId, default: null },
    leadId: { type: Schema.Types.ObjectId, default: null },
    campaignId: { type: Schema.Types.ObjectId, default: null },
    dueAt: { type: Date, required: true },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    revision: { type: Number, required: true, default: 1, min: 1, validate: Number.isInteger },
  },
  { timestamps: true, versionKey: false },
);
schema.index({ assignedToId: 1, status: 1, dueAt: 1, _id: 1 });
schema.index({ companyId: 1, dueAt: 1, _id: 1 });
schema.index({ leadId: 1, dueAt: 1, _id: 1 });
schema.index({ campaignId: 1, dueAt: 1, _id: 1 });
export const Task = mongoose.models.Task ?? mongoose.model('Task', schema);
