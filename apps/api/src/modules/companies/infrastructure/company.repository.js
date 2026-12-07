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
    async create(company) {
      return model.create(company);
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
