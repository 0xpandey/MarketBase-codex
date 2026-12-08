import mongoose from 'mongoose';

const { Schema } = mongoose;
const ownershipEventSchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
    previousRepId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    newRepId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    eventType: { type: String, enum: ['INITIAL_ASSIGNMENT', 'REASSIGNMENT'], required: true },
    reason: { type: String, trim: true },
    performedById: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { versionKey: false, timestamps: false, collection: 'companyOwnershipEvents' },
);

ownershipEventSchema.pre('validate', function validateReassignmentReason() {
  if (this.eventType === 'REASSIGNMENT' && !this.reason?.trim()) {
    this.invalidate('reason', 'Reassignment reason is required.');
  }
});

ownershipEventSchema.index(
  { companyId: 1 },
  {
    name: 'company_ownership_initial_once',
    unique: true,
    partialFilterExpression: { eventType: 'INITIAL_ASSIGNMENT' },
  },
);
ownershipEventSchema.index(
  { companyId: 1, createdAt: 1, _id: 1 },
  { name: 'company_ownership_history_order' },
);

export const CompanyOwnershipEvent =
  mongoose.models.CompanyOwnershipEvent ??
  mongoose.model('CompanyOwnershipEvent', ownershipEventSchema);
