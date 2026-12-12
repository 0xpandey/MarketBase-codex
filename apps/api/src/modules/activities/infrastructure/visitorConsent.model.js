import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    visitorKeyHash: { type: String, required: true, immutable: true, maxlength: 64 },
    proofHash: { type: String, required: true, maxlength: 64 },
    grantedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    withdrawnAt: { type: Date, default: null },
    revision: { type: Number, required: true, default: 1, min: 1 },
  },
  { timestamps: true, versionKey: false },
);
schema.index({ visitorKeyHash: 1 }, { unique: true, name: 'visitor_consent_identity_unique' });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'visitor_consent_expiry' });
export const VisitorConsent =
  mongoose.models.VisitorConsent ?? mongoose.model('VisitorConsent', schema);
