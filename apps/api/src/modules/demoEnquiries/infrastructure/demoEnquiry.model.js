import mongoose from 'mongoose';

const { Schema } = mongoose;
const encryptedPayloadSchema = new Schema(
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
    submissionId: { type: String, required: true, immutable: true, maxlength: 36 },
    encryptedPayload: { type: encryptedPayloadSchema, required: false, default: null },
    visitorKeyHash: { type: String, default: null, maxlength: 64 },
    sessionKeyHash: { type: String, default: null, maxlength: 64 },
    companyCandidateIds: { type: [Schema.Types.ObjectId], default: [] },
    contactCandidateIds: { type: [Schema.Types.ObjectId], default: [] },
    companyId: { type: Schema.Types.ObjectId, default: null },
    contactId: { type: Schema.Types.ObjectId, default: null },
    encryptedVerificationNote: { type: encryptedPayloadSchema, default: null },
    associatedAt: { type: Date, default: null },
    associatedById: { type: Schema.Types.ObjectId, default: null },
    revision: { type: Number, required: true, default: 1, min: 1, validate: Number.isInteger },
    purgedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);
schema.index({ submissionId: 1 }, { unique: true, name: 'demo_enquiry_submission_unique' });
schema.index({ companyId: 1, createdAt: -1 });
schema.index({ visitorKeyHash: 1 });
schema.index({ createdAt: 1, purgedAt: 1 });

export const DemoEnquiry = mongoose.models.DemoEnquiry ?? mongoose.model('DemoEnquiry', schema);
