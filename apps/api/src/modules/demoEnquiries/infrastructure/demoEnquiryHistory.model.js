import mongoose from 'mongoose';

const { Schema } = mongoose;
const encryptedValueSchema = new Schema(
  {
    keyId: { type: String, required: true, immutable: true },
    nonce: { type: String, required: true, immutable: true },
    authTag: { type: String, required: true, immutable: true },
    ciphertext: { type: String, required: true, immutable: true },
  },
  { _id: false },
);
const schema = new Schema(
  {
    enquiryId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    eventType: { type: String, enum: ['RECEIVED', 'ASSOCIATED'], required: true, immutable: true },
    performedById: { type: Schema.Types.ObjectId, default: null, immutable: true },
    companyId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    contactId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    encryptedNote: { type: encryptedValueSchema, default: null },
    redactedAt: { type: Date, default: null },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { versionKey: false },
);
schema.index({ enquiryId: 1, createdAt: 1, _id: 1 });
export const DemoEnquiryHistory =
  mongoose.models.DemoEnquiryHistory ?? mongoose.model('DemoEnquiryHistory', schema);
