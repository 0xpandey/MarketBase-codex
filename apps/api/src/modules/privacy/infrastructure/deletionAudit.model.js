import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    eventType: {
      type: String,
      enum: ['TRACKING_WITHDRAWAL', 'WEBSITE_RETENTION', 'ENQUIRY_RETENTION'],
      required: true,
      immutable: true,
    },
    deletedWebsiteEvents: { type: Number, default: 0, immutable: true },
    unlinkedEnquiries: { type: Number, default: 0, immutable: true },
    purgedEnquiries: { type: Number, default: 0, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
    expiresAt: { type: Date, required: true, immutable: true },
  },
  { versionKey: false },
);
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'privacy_deletion_audit_expiry' });
export const DeletionAudit =
  mongoose.models.DeletionAudit ?? mongoose.model('DeletionAudit', schema);
