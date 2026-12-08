import mongoose from 'mongoose';
const { Schema } = mongoose;
const schema = new Schema(
  {
    leadId: { type: Schema.Types.ObjectId, required: true },
    eventType: { type: String, enum: ['STAGE_CHANGED', 'REASSIGNED'], required: true },
    previousValue: String,
    newValue: String,
    performedById: { type: Schema.Types.ObjectId, required: true },
    reason: { type: String, required: true },
    createdAt: { type: Date, required: true },
  },
  { versionKey: false },
);
schema.index({ leadId: 1, createdAt: 1, _id: 1 });
export const LeadHistory = mongoose.models.LeadHistory ?? mongoose.model('LeadHistory', schema);
