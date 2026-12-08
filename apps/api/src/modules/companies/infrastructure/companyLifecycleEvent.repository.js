import { CompanyLifecycleEvent } from './companyLifecycleEvent.model.js';

export function createCompanyLifecycleEventRepository(model = CompanyLifecycleEvent) {
  return Object.freeze({
    async append(event, session) {
      const [created] = await model.create([event], session ? { session } : {});
      return created;
    },
    async readForCompany({ companyId, skip, limit }) {
      return model
        .find({ companyId })
        .sort({ createdAt: 1, _id: 1 })
        .skip(skip)
        .limit(limit)
        .lean();
    },
    async countForCompany(companyId) {
      return model.countDocuments({ companyId });
    },
  });
}

export const companyLifecycleEventRepository = createCompanyLifecycleEventRepository();
