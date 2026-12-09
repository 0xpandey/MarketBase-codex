import mongoose from 'mongoose';

const { Schema } = mongoose;
const schema = new Schema(
  {
    campaignId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    companyId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    status: {
      type: String,
      enum: ['Not Started', 'Engaged', 'Responded', 'Converted', 'Disqualified'],
      required: true,
      default: 'Not Started',
    },
    selectedById: { type: Schema.Types.ObjectId, required: true, immutable: true },
    removedAt: { type: Date, default: null },
    removedById: { type: Schema.Types.ObjectId, default: null },
    revision: { type: Number, required: true, default: 1, min: 1, validate: Number.isInteger },
  },
  { timestamps: true, versionKey: false },
);
schema.index({ campaignId: 1, companyId: 1 }, { unique: true, name: 'campaign_company_unique' });
schema.index({ campaignId: 1, status: 1, removedAt: 1 });
export const CampaignAccount =
  mongoose.models.CampaignAccount ?? mongoose.model('CampaignAccount', schema);
