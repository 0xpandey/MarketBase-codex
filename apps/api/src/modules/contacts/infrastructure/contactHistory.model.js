import mongoose from 'mongoose';
const { Schema } = mongoose;
const schema = new Schema(
  {
    contactId: { type: Schema.Types.ObjectId, required: true },
    eventType: { type: String, enum: ['TRANSFERRED', 'ARCHIVED', 'REACTIVATED'], required: true },
    previousCompanyId: Schema.Types.ObjectId,
    newCompanyId: Schema.Types.ObjectId,
    performedById: { type: Schema.Types.ObjectId, required: true },
    reason: String,
    createdAt: { type: Date, required: true },
  },
  { versionKey: false },
);
schema.index({ contactId: 1, createdAt: 1, _id: 1 });
export const ContactHistory =
  mongoose.models.ContactHistory ?? mongoose.model('ContactHistory', schema);
