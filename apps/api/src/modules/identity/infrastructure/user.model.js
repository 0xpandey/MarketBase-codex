import mongoose from 'mongoose';
import { ACCOUNT_STATUSES, MFA_STATUSES, USER_ROLES, normalizeEmail } from '../domain/roles.js';

const { Schema } = mongoose;
const encryptedSecretSchema = new Schema(
  {
    ciphertext: { type: String, required: true },
    nonce: { type: String, required: true },
    authTag: { type: String, required: true },
    keyId: { type: String, required: true },
  },
  { _id: false },
);

const userSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/u,
    },
    normalizedEmail: {
      type: String,
      required: true,
      select: false,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: { type: String, enum: USER_ROLES, required: true },
    status: { type: String, enum: ACCOUNT_STATUSES, required: true },
    mfa: {
      status: { type: String, enum: MFA_STATUSES, required: true },
      secret: { type: encryptedSecretSchema, default: undefined, select: false },
      pendingSecret: { type: encryptedSecretSchema, default: undefined, select: false },
      verifiedAt: { type: Date, default: null, select: false },
      lastTotpTimeStep: { type: Number, default: null, select: false },
      recoveryCodeHashes: { type: [String], default: undefined, select: false },
    },
    bootstrapKey: { type: String, select: false },
  },
  {
    timestamps: true,
    versionKey: '__v',
    toJSON: {
      transform(_document, result) {
        delete result.passwordHash;
        delete result.normalizedEmail;
        delete result.bootstrapKey;
        if (result.mfa) {
          delete result.mfa.secret;
          delete result.mfa.pendingSecret;
          delete result.mfa.verifiedAt;
          delete result.mfa.lastTotpTimeStep;
          delete result.mfa.recoveryCodeHashes;
        }
        return result;
      },
    },
    toObject: {
      transform(_document, result) {
        delete result.passwordHash;
        delete result.normalizedEmail;
        delete result.bootstrapKey;
        if (result.mfa) {
          delete result.mfa.secret;
          delete result.mfa.pendingSecret;
          delete result.mfa.verifiedAt;
          delete result.mfa.lastTotpTimeStep;
          delete result.mfa.recoveryCodeHashes;
        }
        return result;
      },
    },
  },
);

userSchema.pre('validate', function normalizeUserEmail() {
  this.email = normalizeEmail(this.email);
  this.normalizedEmail = this.email;
  if (this.role === 'Admin' && this.mfa?.status === 'notEnabled') {
    this.invalidate('mfa.status', 'Admin accounts require MFA enrollment.');
  }
  if (this.mfa?.status === 'enrolled' && (!this.mfa.secret?.ciphertext || !this.mfa.verifiedAt)) {
    this.invalidate('mfa.status', 'MFA must be verified before it is enabled.');
  }
});

userSchema.index({ normalizedEmail: 1 }, { unique: true, name: 'user_email_unique' });
userSchema.index(
  { bootstrapKey: 1 },
  {
    unique: true,
    name: 'first_admin_bootstrap_unique',
    partialFilterExpression: { bootstrapKey: 'first-admin' },
  },
);

export const User = mongoose.models.User ?? mongoose.model('User', userSchema);
