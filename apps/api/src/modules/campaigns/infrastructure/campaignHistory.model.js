import mongoose from 'mongoose';

const { Schema } = mongoose;
const schema = new Schema(
  {
    campaignId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    eventType: {
      type: String,
      enum: ['CREATED', 'UPDATED', 'ACTIVATED', 'COMPLETED', 'REOPENED'],
      required: true,
      immutable: true,
    },
    performedById: { type: Schema.Types.ObjectId, required: true, immutable: true },
    changedFields: { type: [String], default: undefined, immutable: true },
    reason: { type: String, default: null, maxlength: 500, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { versionKey: false },
);
schema.index({ campaignId: 1, createdAt: 1, _id: 1 });
export const CampaignHistory =
  mongoose.models.CampaignHistory ?? mongoose.model('CampaignHistory', schema);
