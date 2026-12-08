import mongoose from 'mongoose';
const { Schema } = mongoose;
const schema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, required: true, index: true },
    primaryContactId: { type: Schema.Types.ObjectId, required: true, index: true },
    assignedRepId: { type: Schema.Types.ObjectId, required: true, index: true },
    source: { type: String, required: true, trim: true, maxlength: 100 },
    stage: {
      type: String,
      enum: ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Converted', 'Lost'],
      default: 'New',
      required: true,
    },
    estimatedValue: Schema.Types.Decimal128,
    expectedCloseDate: Date,
    duplicateReview: { type: Boolean, default: false },
    revision: { type: Number, required: true, default: 1, min: 1 },
  },
  { timestamps: true, versionKey: false },
);
schema.index({ assignedRepId: 1, stage: 1, updatedAt: -1 });
schema.index({ companyId: 1, stage: 1 });
schema.index({ companyId: 1, primaryContactId: 1, stage: 1 });
export const Lead = mongoose.models.Lead ?? mongoose.model('Lead', schema);
