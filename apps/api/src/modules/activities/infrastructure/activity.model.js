import mongoose from 'mongoose';

const { Schema } = mongoose;
const schema = new Schema(
  {
    source: { type: String, enum: ['Manual', 'Website'], required: true, immutable: true },
    type: { type: String, enum: ['Call', 'Meeting', 'Email', 'Note', 'Task'], required: true },
    companyId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    contactId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    leadId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    responsibleUserId: {
      type: Schema.Types.ObjectId,
      required: function requiredOwner() {
        return this.source === 'Manual';
      },
      immutable: true,
    },
    createdById: { type: Schema.Types.ObjectId, required: true, immutable: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 5000, default: '' },
    status: { type: String, enum: ['Pending', 'Completed', 'Cancelled'], required: true },
    dueAt: {
      type: Date,
      default: null,
      required: function taskRequiresDate() {
        return this.type === 'Task';
      },
    },
    occurredAt: { type: Date, required: true },
    completedAt: { type: Date, default: null },
    completedById: { type: Schema.Types.ObjectId, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledById: { type: Schema.Types.ObjectId, default: null },
    revision: { type: Number, required: true, default: 1, min: 1, validate: Number.isInteger },
  },
  { timestamps: true, versionKey: false },
);
schema.index({ companyId: 1, occurredAt: -1, _id: -1 });
schema.index({ responsibleUserId: 1, status: 1, dueAt: 1 });
schema.index({ companyId: 1, status: 1, dueAt: 1 });
schema.index({ source: 1, status: 1, dueAt: 1 });
schema.index({ leadId: 1, occurredAt: -1, _id: -1 });
schema.index({ contactId: 1, occurredAt: -1, _id: -1 });
export const Activity = mongoose.models.Activity ?? mongoose.model('Activity', schema);
