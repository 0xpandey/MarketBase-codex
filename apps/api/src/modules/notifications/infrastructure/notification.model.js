import mongoose from 'mongoose';

const { Schema } = mongoose;
const schema = new Schema(
  {
    recipientUserId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    type: {
      type: String,
      enum: [
        'Task assigned',
        'Task reminder',
        'Task overdue',
        'Lead assigned',
        'Lead reassigned',
        'Company reassigned',
        'Campaign enquiry',
        'Lead converted',
      ],
      required: true,
      immutable: true,
    },
    title: { type: String, required: true, maxlength: 200, immutable: true },
    taskId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    leadId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    companyId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    campaignId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    idempotencyKey: { type: String, required: true, immutable: true, maxlength: 100 },
    readAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);
schema.index({ recipientUserId: 1, createdAt: -1, _id: -1 });
schema.index({ idempotencyKey: 1 }, { unique: true, name: 'notification_idempotency_unique' });
export const Notification = mongoose.models.Notification ?? mongoose.model('Notification', schema);
