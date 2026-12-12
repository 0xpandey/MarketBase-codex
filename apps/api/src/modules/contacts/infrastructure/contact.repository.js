import { Contact } from './contact.model.js';
import { ContactHistory } from './contactHistory.model.js';
export const contactRepository = Object.freeze({
  findById: (id) => Contact.findById(id).select('+normalizedEmail').lean(),
  list: (filter, search, sort, skip, limit) => {
    const query = Contact.find(filter)
      .select('+normalizedEmail')
      .sort(sort)
      .skip(skip)
      .limit(limit);
    if (search) query.or([{ name: search.regex }, { normalizedEmail: search.regex }]);
    return query.lean();
  },
  count: (filter, search) => {
    const query = Contact.countDocuments(filter);
    if (search) query.or([{ name: search.regex }, { normalizedEmail: search.regex }]);
    return query;
  },
  countForCompanies: (companyIds) =>
    Contact.countDocuments(
      Array.isArray(companyIds)
        ? { companyId: { $in: companyIds }, archivedAt: null }
        : { archivedAt: null },
    ),
  duplicates: (normalizedEmail, excludeId) =>
    Contact.find({ normalizedEmail, ...(excludeId ? { _id: { $ne: excludeId } } : {}) })
      .select('_id companyId name email')
      .lean(),
  create: (data) => Contact.create(data),
  registerLeadAssociation: (id, companyId, revision, session) =>
    Contact.findOneAndUpdate(
      { _id: id, companyId, revision, archivedAt: null },
      { $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    ).lean(),
  update: (id, revision, changes) =>
    Contact.findOneAndUpdate(
      { _id: id, revision, archivedAt: null },
      { $set: changes, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true },
    )
      .select('+normalizedEmail')
      .lean(),
  transfer: (id, revision, companyId, session) =>
    Contact.findOneAndUpdate(
      { _id: id, revision, archivedAt: null },
      { $set: { companyId }, $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    ).lean(),
  lifecycle: (id, revision, archivedAt, session) =>
    Contact.findOneAndUpdate(
      { _id: id, revision, archivedAt: archivedAt ? null : { $ne: null } },
      { $set: { archivedAt }, $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    ).lean(),
  appendHistory: (entry, session) => ContactHistory.create([entry], session ? { session } : {}),
  findHistory: (id) => ContactHistory.find({ contactId: id }).sort({ createdAt: 1, _id: 1 }).lean(),
});
