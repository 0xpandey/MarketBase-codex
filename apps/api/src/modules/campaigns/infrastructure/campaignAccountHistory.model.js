import mongoose from 'mongoose';

const { Schema } = mongoose;
const schema = new Schema(
  {
    campaignId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    companyId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    eventType: {
      type: String,
      enum: ['SELECTED', 'STATUS_CHANGED', 'REMOVED'],
      required: true,
      immutable: true,
    },
    status: {
      type: String,
      enum: ['Not Started', 'Engaged', 'Responded', 'Converted', 'Disqualified'],
      required: true,
      immutable: true,
    },
    performedById: { type: Schema.Types.ObjectId, required: true, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { versionKey: false },
);
schema.index({ campaignId: 1, companyId: 1, createdAt: 1, _id: 1 });
export const CampaignAccountHistory =
  mongoose.models.CampaignAccountHistory ?? mongoose.model('CampaignAccountHistory', schema);
