import mongoose from 'mongoose';

const sessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    tokenFamilyId: { type: String, required: true, select: false },
    currentTokenHash: { type: String, required: true, select: false },
    usedTokenHashes: { type: [String], default: [], select: false },
    lastActivityAt: { type: Date, required: true },
    idleExpiresAt: { type: Date, required: true },
    absoluteExpiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revocationReason: {
      type: String,
      enum: ['logout', 'refresh-reuse', 'security'],
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_document, result) {
        delete result.currentTokenHash;
        delete result.usedTokenHashes;
        delete result.tokenFamilyId;
        return result;
      },
    },
    toObject: {
      transform(_document, result) {
        delete result.currentTokenHash;
        delete result.usedTokenHashes;
        delete result.tokenFamilyId;
        return result;
      },
    },
  },
);

sessionSchema.index(
  { currentTokenHash: 1 },
  { unique: true, name: 'session_current_token_hash_unique' },
);
sessionSchema.index({ usedTokenHashes: 1 }, { name: 'session_used_token_hash_lookup' });
sessionSchema.index({ tokenFamilyId: 1 }, { unique: true, name: 'session_token_family_unique' });
sessionSchema.index({ userId: 1, revokedAt: 1, createdAt: -1 }, { name: 'session_user_listing' });

export const Session = mongoose.models.Session ?? mongoose.model('Session', sessionSchema);
