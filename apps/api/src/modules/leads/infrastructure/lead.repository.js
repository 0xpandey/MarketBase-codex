import { Lead } from './lead.model.js';
import { LeadHistory } from './leadHistory.model.js';
export const leadRepository = Object.freeze({
  create: (data, session) => Lead.create([data], session ? { session } : {}).then(([lead]) => lead),
  find: (id) => Lead.findById(id).lean(),
  list: (filter, regex, sort, skip, limit) => {
    const query = Lead.find(filter).sort(sort).skip(skip).limit(limit);
    if (regex) query.or([{ source: regex }]);
    return query.lean();
  },
  count: (filter, regex) => {
    const query = Lead.countDocuments(filter);
    if (regex) query.or([{ source: regex }]);
    return query;
  },
  duplicates: (companyId, primaryContactId, session) =>
    Lead.find({ companyId, primaryContactId }).session(session).select('_id stage source').lean(),
  update: (id, revision, changes) =>
    Lead.findOneAndUpdate(
      { _id: id, revision },
      { $set: changes, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true },
    ).lean(),
  transition: (id, revision, stage, session) =>
    Lead.findOneAndUpdate(
      { _id: id, revision, stage: { $nin: ['Converted', 'Lost'] } },
      { $set: { stage }, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean(),
  reassign: (id, revision, assignedRepId, session) =>
    Lead.findOneAndUpdate(
      { _id: id, revision },
      { $set: { assignedRepId }, $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    ).lean(),
  hasContact: (id, session) => Lead.exists({ primaryContactId: id }).session(session),
  history: (id) => LeadHistory.find({ leadId: id }).sort({ createdAt: 1, _id: 1 }).lean(),
  idsForRepresentative: (assignedRepId) => Lead.distinct('_id', { assignedRepId }),
  appendHistory: (entry, session) => LeadHistory.create([entry], session ? { session } : {}),
  dashboardSummary: async ({ filter, from, to, previousFrom, previousTo }) => {
    const [summary] = await Lead.aggregate([
      { $match: filter },
      {
        $facet: {
          byStage: [{ $group: { _id: '$stage', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
          bySource: [{ $group: { _id: '$source', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
          byAssignee: [{ $group: { _id: '$assignedRepId', count: { $sum: 1 } } }],
          period: [{ $match: { createdAt: { $gte: from, $lt: to } } }, { $count: 'count' }],
          previousPeriod: [
            { $match: { createdAt: { $gte: previousFrom, $lt: previousTo } } },
            { $count: 'count' },
          ],
        },
      },
    ]);
    const total = summary.byStage.reduce((sum, row) => sum + row.count, 0);
    return {
      total,
      byStage: Object.fromEntries(summary.byStage.map(({ _id, count }) => [_id, count])),
      bySource: Object.fromEntries(summary.bySource.map(({ _id, count }) => [_id, count])),
      byAssignee: summary.byAssignee.map(({ _id, count }) => ({
        assignedToId: String(_id),
        total: count,
      })),
      createdInPeriod: summary.period[0]?.count ?? 0,
      createdInPreviousPeriod: summary.previousPeriod[0]?.count ?? 0,
    };
  },
});
