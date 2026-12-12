import { Campaign } from './campaign.model.js';
import { CampaignAccount } from './campaignAccount.model.js';
import { CampaignHistory } from './campaignHistory.model.js';
import { CampaignAccountHistory } from './campaignAccountHistory.model.js';

export const campaignRepository = Object.freeze({
  create: (data, session) => Campaign.create([data], { session }).then(([record]) => record),
  find: (id, session) => {
    const query = Campaign.findById(id).lean();
    if (session) query.session(session);
    return query;
  },
  list: ({ skip, limit }) =>
    Campaign.find().sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
  count: () => Campaign.countDocuments(),
  updateDraft: ({ id, revision, changes }, session) =>
    Campaign.findOneAndUpdate(
      { _id: id, revision, status: 'Draft' },
      { $set: changes, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean(),
  transition: ({ id, revision, status, fields = {} }, session) =>
    Campaign.findOneAndUpdate(
      { _id: id, revision },
      { $set: { status, ...fields }, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean(),
  touchMembershipVersion: ({ id, statuses }, session) =>
    Campaign.findOneAndUpdate(
      { _id: id, status: { $in: statuses } },
      { $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    ).lean(),
  appendHistory: (event, session) => CampaignHistory.create([event], { session }),
  history: (id) => CampaignHistory.find({ campaignId: id }).sort({ createdAt: 1, _id: 1 }).lean(),
  accounts: ({ campaignId, page, limit, includeRemoved = false }) =>
    CampaignAccount.find({ campaignId, ...(includeRemoved ? {} : { removedAt: null }) })
      .sort({ createdAt: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  countAccounts: ({ campaignId, includeRemoved = false }) =>
    CampaignAccount.countDocuments({ campaignId, ...(includeRemoved ? {} : { removedAt: null }) }),
  findAccount: (campaignId, companyId, session) => {
    const query = CampaignAccount.findOne({ campaignId, companyId }).lean();
    if (session) query.session(session);
    return query;
  },
  createAccount: (data, session) =>
    CampaignAccount.create([data], { session }).then(([record]) => record),
  reselectAccount: ({ id, revision }, session) =>
    CampaignAccount.findOneAndUpdate(
      { _id: id, revision, removedAt: { $ne: null } },
      { $set: { removedAt: null, removedById: null }, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean(),
  updateAccountStatus: ({ id, revision, status }, session) =>
    CampaignAccount.findOneAndUpdate(
      { _id: id, revision, removedAt: null },
      { $set: { status }, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean(),
  removeAccount: ({ id, revision, removedAt, removedById }, session) =>
    CampaignAccount.findOneAndUpdate(
      { _id: id, revision, removedAt: null },
      { $set: { removedAt, removedById }, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean(),
  appendAccountHistory: (event, session) => CampaignAccountHistory.create([event], { session }),
  accountHistory: ({ campaignId, companyId }) =>
    CampaignAccountHistory.find({ campaignId, companyId }).sort({ createdAt: 1, _id: 1 }).lean(),
  dashboardSummary: async () => {
    const [campaignsByStatus, membersByStatus] = await Promise.all([
      Campaign.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      CampaignAccount.aggregate([
        { $match: { removedAt: null } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
    ]);
    return {
      campaigns: Object.fromEntries(campaignsByStatus.map(({ _id, count }) => [_id, count])),
      members: Object.fromEntries(membersByStatus.map(({ _id, count }) => [_id, count])),
    };
  },
});
