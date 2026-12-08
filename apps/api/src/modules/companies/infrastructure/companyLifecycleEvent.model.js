import mongoose from 'mongoose';

const { Schema } = mongoose;
const companyLifecycleEventSchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, immutable: true },
    eventType: {
      type: String,
      enum: ['ARCHIVED', 'REACTIVATED'],
      required: true,
      immutable: true,
    },
    performedById: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { versionKey: false, timestamps: false, collection: 'companyLifecycleEvents' },
);

companyLifecycleEventSchema.index(
  { companyId: 1, createdAt: 1, _id: 1 },
  { name: 'company_lifecycle_history_order' },
);

export const CompanyLifecycleEvent =
  mongoose.models.CompanyLifecycleEvent ??
  mongoose.model('CompanyLifecycleEvent', companyLifecycleEventSchema);
