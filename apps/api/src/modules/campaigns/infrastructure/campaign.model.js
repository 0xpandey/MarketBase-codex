import mongoose from 'mongoose';

const { Schema } = mongoose;
const locationSchema = new Schema(
  {
    country: { type: String, trim: true, maxlength: 100 },
    state: { type: String, trim: true, maxlength: 100 },
    city: { type: String, trim: true, maxlength: 100 },
  },
  { _id: false },
);
const criteriaSchema = new Schema(
  {
    industry: { type: String, trim: true, maxlength: 100 },
    location: { type: locationSchema, default: undefined },
    minimumIntent: { type: String, enum: ['Low', 'Medium', 'High'] },
    companySize: { type: String, enum: ['Small', 'Medium', 'Large'] },
  },
  { _id: false },
);
const schema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    status: {
      type: String,
      enum: ['Draft', 'Active', 'Completed'],
      required: true,
      default: 'Draft',
    },
    targetCriteria: { type: criteriaSchema, required: true, default: {} },
    createdById: { type: Schema.Types.ObjectId, required: true, immutable: true },
    activatedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    reopenedAt: { type: Date, default: null },
    reopenedById: { type: Schema.Types.ObjectId, default: null },
    reopenReason: { type: String, default: null, maxlength: 500 },
    revision: { type: Number, required: true, default: 1, min: 1, validate: Number.isInteger },
  },
  { timestamps: true, versionKey: false },
);
schema.index({ status: 1, updatedAt: -1, _id: -1 });
export const Campaign = mongoose.models.Campaign ?? mongoose.model('Campaign', schema);
