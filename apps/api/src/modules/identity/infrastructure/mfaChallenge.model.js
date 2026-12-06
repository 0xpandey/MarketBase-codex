import mongoose from 'mongoose';

const challengeSchema = new mongoose.Schema(
  {
    challengeHash: { type: String, required: true, select: false },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    purpose: {
      type: String,
      enum: ['mfaLogin', 'adminEnrollment', 'adminEnrollmentVerify'],
      required: true,
    },
    createdAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: false },
);

challengeSchema.index(
  { challengeHash: 1 },
  { unique: true, name: 'identity_mfa_challenge_hash_unique' },
);
challengeSchema.index(
  { userId: 1, purpose: 1, expiresAt: 1 },
  { name: 'identity_mfa_challenge_user_purpose' },
);

export const MfaChallenge =
  mongoose.models.MfaChallenge ?? mongoose.model('MfaChallenge', challengeSchema);
