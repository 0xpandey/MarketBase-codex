import { CompanyOwnershipEvent } from './companyOwnershipEvent.model.js';

export function createCompanyOwnershipEventRepository(model = CompanyOwnershipEvent) {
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
    async appendInitialIfAbsent(event) {
      return model.updateOne(
        { companyId: event.companyId, eventType: 'INITIAL_ASSIGNMENT' },
        { $setOnInsert: event },
        { upsert: true, setDefaultsOnInsert: true },
      );
    },
    async hasInitial(companyId) {
      return Boolean(await model.exists({ companyId, eventType: 'INITIAL_ASSIGNMENT' }));
    },
  });
}

export const companyOwnershipEventRepository = createCompanyOwnershipEventRepository();
