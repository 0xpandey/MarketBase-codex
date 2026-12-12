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
        { _id: companyId, ...scope, revision: expectedRevision, archivedAt: null },
        update,
        { returnDocument: 'after', runValidators: true },
      );
    },
    async assign({ companyId, scope, expectedRevision, assignedRepId, session }) {
      return model.findOneAndUpdate(
        { _id: companyId, ...scope, revision: expectedRevision, archivedAt: null },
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
    async archive({ companyId, expectedRevision, actorId, archivedAt, session }) {
      return model.findOneAndUpdate(
        { _id: companyId, revision: expectedRevision, archivedAt: null },
        { $set: { archivedAt, archivedById: actorId }, $inc: { revision: 1 } },
        { returnDocument: 'after', runValidators: true, session },
      );
    },
    async reactivate({ companyId, expectedRevision, session }) {
      return model.findOneAndUpdate(
        { _id: companyId, revision: expectedRevision, archivedAt: { $ne: null } },
        { $set: { archivedAt: null, archivedById: null }, $inc: { revision: 1 } },
        { returnDocument: 'after', runValidators: true, session },
      );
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
    async listAccessibleIds(filter) {
      return model.find(filter).distinct('_id');
    },
    async dashboardCounts(filter) {
      return model.aggregate([
        { $match: filter },
        { $group: { _id: '$status', count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]);
    },
  });
}

export const companyRepository = createCompanyRepository();
