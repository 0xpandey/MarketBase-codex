import mongoose from 'mongoose';

const { Schema } = mongoose;
const contactSchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    email: { type: String, required: true, trim: true, maxlength: 320 },
    normalizedEmail: { type: String, required: true, select: false },
    phone: { type: String, trim: true, maxlength: 50 },
    title: { type: String, trim: true, maxlength: 100 },
    revision: { type: Number, required: true, default: 1, min: 1 },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);
contactSchema.index({ companyId: 1, normalizedEmail: 1 });
contactSchema.index({ normalizedEmail: 1 });
contactSchema.index({ companyId: 1, archivedAt: 1, name: 1 });
export const Contact = mongoose.models.Contact ?? mongoose.model('Contact', contactSchema);
