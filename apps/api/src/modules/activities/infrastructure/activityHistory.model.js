import mongoose from 'mongoose';

const { Schema } = mongoose;
const schema = new Schema(
  {
    activityId: { type: Schema.Types.ObjectId, required: true, index: true, immutable: true },
    eventType: {
      type: String,
      enum: ['CREATED', 'UPDATED', 'COMPLETED', 'CANCELLED', 'WEBSITE_ASSOCIATED'],
      required: true,
      immutable: true,
    },
    performedById: { type: Schema.Types.ObjectId, required: true, immutable: true },
    changedFields: { type: [String], default: undefined, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { versionKey: false },
);
schema.index({ activityId: 1, createdAt: 1, _id: 1 });
export const ActivityHistory =
  mongoose.models.ActivityHistory ?? mongoose.model('ActivityHistory', schema);
