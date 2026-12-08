import { Company } from './company.model.js';

export function createCompanyRepository(model = Company) {
  return Object.freeze({
    async findDuplicateCandidates({ normalizedDomain, normalizedName, scope }) {
      if (normalizedDomain) {
        const byDomain = await model
          .find({ ...scope, normalizedDomain })
          .select('name website industry location status')
          .lean();
        if (byDomain.length) return byDomain;
      }
      return model
        .find({ ...scope, normalizedName })
        .select('name website industry location status')
        .lean();
    },
    async create(company, session) {
      const [created] = await model.create([company], session ? { session } : {});
      return created;
    },
    async updateProfile({ companyId, scope, expectedRevision, changes, unset }) {
      const update = { $set: changes, $inc: { revision: 1 } };
      if (unset) update.$unset = unset;
      return model.findOneAndUpdate(
        { _id: companyId, ...scope, revision: expectedRevision },
        update,
        { returnDocument: 'after', runValidators: true },
      );
    },
    async assign({ companyId, scope, expectedRevision, assignedRepId, session }) {
      return model.findOneAndUpdate(
        { _id: companyId, ...scope, revision: expectedRevision },
        { $set: { assignedRepId }, $inc: { revision: 1 } },
        { returnDocument: 'after', runValidators: true, session },
      );
    },
    async findByIdInSession(companyId, scope, session) {
      return model
        .findOne({ _id: companyId, ...scope })
        .session(session)
        .lean();
    },
    async findForUpdate(companyId, scope) {
      return model
        .findOne({ _id: companyId, ...scope })
        .select('+normalizedName +normalizedDomain')
        .lean();
    },
    async setRevisionIfMissing(companyId) {
      return model.updateOne(
        { _id: companyId, revision: { $exists: false } },
        { $set: { revision: 1 } },
      );
    },
    async listForOwnershipBackfill({ afterId, limit }) {
      const filter = afterId ? { _id: { $gt: afterId } } : {};
      return model
        .find(filter)
        .sort({ _id: 1 })
        .limit(limit)
        .select('_id assignedRepId createdById createdAt revision')
        .lean();
    },
    async findDuplicateCandidatesForEdit({ normalizedDomain, normalizedName, scope, excludeId }) {
      const excludedScope = { ...scope, _id: { $ne: excludeId } };
      if (normalizedDomain) {
        const byDomain = await model
          .find({ ...excludedScope, normalizedDomain })
          .select('name website industry location status')
          .lean();
        if (byDomain.length) return byDomain;
      }
      return model
        .find({ ...excludedScope, normalizedName })
        .select('name website industry location status')
        .lean();
    },
    async list({ filter, search, sort, skip, limit }) {
      const query = model
        .find(filter)
        .select('+normalizedName +normalizedDomain')
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .lean();
      if (search) query.or([{ normalizedName: search.regex }, { normalizedDomain: search.regex }]);
      return query;
    },
    async count(filter, search) {
      const query = model.countDocuments(filter);
      if (search) query.or([{ normalizedName: search.regex }, { normalizedDomain: search.regex }]);
      return query;
    },
    async findById(companyId, filter) {
      return model
        .findOne({ _id: companyId, ...filter })
        .select('+normalizedName +normalizedDomain')
        .lean();
    },
  });
}

export const companyRepository = createCompanyRepository();
