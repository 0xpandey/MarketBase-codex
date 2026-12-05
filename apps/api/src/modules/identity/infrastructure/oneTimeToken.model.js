import mongoose from 'mongoose';

const oneTimeTokenSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, required: true, select: false },
    purpose: { type: String, enum: ['invitation', 'passwordReset'], required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    createdAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    state: { type: String, enum: ['pending', 'consumed', 'revoked'], default: 'pending' },
    consumedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    revocationReason: { type: String, enum: ['replaced'], default: null },
  },
  {
    timestamps: false,
    toJSON: {
      transform(_document, result) {
        delete result.tokenHash;
        return result;
      },
    },
    toObject: {
      transform(_document, result) {
        delete result.tokenHash;
        return result;
      },
    },
  },
);

oneTimeTokenSchema.index(
  { tokenHash: 1 },
  { unique: true, name: 'identity_one_time_token_hash_unique' },
);
oneTimeTokenSchema.index(
  { userId: 1, purpose: 1 },
  {
    unique: true,
    name: 'identity_one_pending_token_per_user_purpose',
    partialFilterExpression: { state: 'pending' },
  },
);
oneTimeTokenSchema.index(
  { userId: 1, purpose: 1, createdAt: -1 },
  { name: 'identity_user_token_history' },
);

export const OneTimeToken =
  mongoose.models.OneTimeToken ?? mongoose.model('OneTimeToken', oneTimeTokenSchema);
