import mongoose from 'mongoose';

const { Schema } = mongoose;
const companySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    normalizedName: { type: String, required: true, select: false },
    website: { type: String, maxlength: 2048 },
    normalizedDomain: { type: String, select: false },
    status: {
      type: String,
      enum: ['Prospect', 'Customer', 'Inactive'],
      default: 'Prospect',
      required: true,
    },
    size: { type: String, enum: ['Small', 'Medium', 'Large'] },
    industry: { type: String, trim: true, maxlength: 100 },
    location: {
      country: { type: String, trim: true, maxlength: 100 },
      state: { type: String, trim: true, maxlength: 100 },
      city: { type: String, trim: true, maxlength: 100 },
    },
    assignedRepId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdById: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    revision: { type: Number, required: true, default: 1, min: 1, validate: Number.isInteger },
    archivedAt: { type: Date, default: null },
    archivedById: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);

companySchema.index({ normalizedName: 1 }, { name: 'company_normalized_name' });
companySchema.index({ normalizedDomain: 1 }, { name: 'company_normalized_domain', sparse: true });
companySchema.index({ status: 1 }, { name: 'company_status' });
companySchema.index({ size: 1 }, { name: 'company_size' });
companySchema.index({ industry: 1 }, { name: 'company_industry' });
companySchema.index({ 'location.country': 1 }, { name: 'company_country' });
companySchema.index({ assignedRepId: 1 }, { name: 'company_assigned_rep' });
companySchema.index({ archivedAt: 1 }, { name: 'company_archived' });

export const Company = mongoose.models.Company ?? mongoose.model('Company', companySchema);
