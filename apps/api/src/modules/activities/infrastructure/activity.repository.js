import { Activity } from './activity.model.js';
import { ActivityHistory } from './activityHistory.model.js';
import { VisitorConsent } from './visitorConsent.model.js';

export const activityRepository = Object.freeze({
  create: (data, session) => Activity.create([data], { session }).then(([activity]) => activity),
  find: (id) => Activity.findById(id).lean(),
  findWebsiteEvent: (eventId, session) => {
    const query = Activity.findOne({ source: 'Website', eventId }).lean();
    if (session) query.session(session);
    return query;
  },
  findWebsiteSignal: ({ visitorKeyHash, sessionKeyHash, type }, session) => {
    const query = Activity.findOne({
      source: 'Website',
      visitorKeyHash,
      sessionKeyHash,
      type,
    }).lean();
    if (session) query.session(session);
    return query;
  },
  hasPreviousVisitorSession: (visitorKeyHash, sessionKeyHash, session) => {
    const query = Activity.exists({
      source: 'Website',
      visitorKeyHash,
      sessionKeyHash: { $ne: sessionKeyHash },
    });
    if (session) query.session(session);
    return query.then(Boolean);
  },
  listWebsiteEvents: ({ filter, skip, limit }) =>
    Activity.find({ source: 'Website', ...filter })
      .select('type title companyId contactId enquiryId occurredAt')
      .sort({ occurredAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  countWebsiteEvents: (filter) => Activity.countDocuments({ source: 'Website', ...filter }),
  websiteIntentSignals: (companyId) =>
    Activity.find({ source: 'Website', companyId })
      .select('source type occurredAt visitorKeyHash sessionKeyHash')
      .sort({ occurredAt: 1, _id: 1 })
      .lean(),
  visitorEventsForAssociation: (visitorKeyHash) =>
    Activity.find({ source: 'Website', visitorKeyHash, companyId: null })
      .select('_id type occurredAt')
      .sort({ occurredAt: 1, _id: 1 })
      .lean(),
  associateVisitorEvents: ({ visitorKeyHash, companyId, contactId, session }) =>
    Activity.updateMany(
      { source: 'Website', visitorKeyHash, companyId: null },
      { $set: { companyId, contactId }, $inc: { revision: 1 } },
      { session },
    ),
  updateWebsiteAssociation: ({ activityId, companyId, contactId, session }) =>
    Activity.findOneAndUpdate(
      { _id: activityId, source: 'Website', companyId: null },
      { $set: { companyId, contactId }, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean(),
  list: (filter, regex, sort, skip, limit) => {
    const query = Activity.find(filter).sort(sort).skip(skip).limit(limit);
    if (regex) query.or([{ title: regex }, { description: regex }]);
    return query.lean();
  },
  count: (filter, regex) => {
    const query = Activity.countDocuments(filter);
    if (regex) query.or([{ title: regex }, { description: regex }]);
    return query;
  },
  update: (id, revision, changes, session) =>
    Activity.findOneAndUpdate(
      { _id: id, revision, source: 'Manual', status: 'Pending' },
      { $set: changes, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean(),
  transition: (id, revision, status, actorId, at, session) => {
    const changes =
      status === 'Completed'
        ? { status, completedAt: at, completedById: actorId }
        : { status, cancelledAt: at, cancelledById: actorId };
    return Activity.findOneAndUpdate(
      { _id: id, revision, source: 'Manual', status: 'Pending' },
      { $set: changes, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean();
  },
  appendHistory: (event, session) => ActivityHistory.create([event], { session }),
  history: (id) => ActivityHistory.find({ activityId: id }).sort({ createdAt: 1, _id: 1 }).lean(),
  timeline: (filter, skip, limit) =>
    Activity.find(filter).sort({ occurredAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
  timelineCount: (filter) => Activity.countDocuments(filter),
  intentOverview: async (companyIds) => {
    if (!companyIds.length) return { items: [], byClassification: {} };
    const [result] = await Activity.aggregate([
      { $match: { source: 'Website', companyId: { $in: companyIds } } },
      { $sort: { occurredAt: 1, _id: 1 } },
      {
        $group: {
          _id: {
            companyId: '$companyId',
            visitorKeyHash: '$visitorKeyHash',
            sessionKeyHash: '$sessionKeyHash',
            type: '$type',
          },
          points: {
            $first: {
              $switch: {
                branches: [
                  { case: { $eq: ['$type', 'Homepage'] }, then: 5 },
                  { case: { $eq: ['$type', 'Product page'] }, then: 10 },
                  { case: { $eq: ['$type', 'Pricing page'] }, then: 20 },
                  { case: { $eq: ['$type', 'Brochure download'] }, then: 15 },
                  { case: { $eq: ['$type', 'Contact form'] }, then: 30 },
                  { case: { $eq: ['$type', 'Repeat visit'] }, then: 10 },
                ],
                default: 0,
              },
            },
          },
        },
      },
      { $group: { _id: '$_id.companyId', score: { $sum: '$points' } } },
      { $project: { score: { $min: ['$score', 100] } } },
      {
        $facet: {
          companies: [{ $sort: { score: -1, _id: 1 } }, { $limit: 100 }],
          byClassification: [
            {
              $project: {
                classification: {
                  $switch: {
                    branches: [
                      { case: { $gte: ['$score', 70] }, then: 'High' },
                      { case: { $gte: ['$score', 40] }, then: 'Medium' },
                    ],
                    default: 'Low',
                  },
                },
              },
            },
            { $group: { _id: '$classification', count: { $sum: 1 } } },
          ],
        },
      },
    ]);
    return {
      items: result.companies.map(({ _id, score }) => ({
        companyId: String(_id),
        score,
        classification: score >= 70 ? 'High' : score >= 40 ? 'Medium' : 'Low',
      })),
      byClassification: Object.fromEntries(
        result.byClassification.map(({ _id, count }) => [_id, count]),
      ),
    };
  },
  websitePeriodSummary: async ({ from, to }) => {
    const [summary] = await Activity.aggregate([
      { $match: { source: 'Website', occurredAt: { $gte: from, $lt: to } } },
      {
        $facet: {
          byType: [{ $group: { _id: '$type', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
          total: [{ $count: 'count' }],
          recent: [
            { $sort: { occurredAt: -1, _id: -1 } },
            { $limit: 5 },
            { $project: { type: 1, companyId: 1, contactId: 1, occurredAt: 1 } },
          ],
        },
      },
    ]);
    return {
      total: summary.total[0]?.count ?? 0,
      byType: Object.fromEntries(summary.byType.map(({ _id, count }) => [_id, count])),
      recent: summary.recent,
    };
  },
  manualDashboardSummary: async ({ filter, now, from, to }) => {
    const [summary] = await Activity.aggregate([
      { $match: filter },
      {
        $facet: {
          byStatus: [{ $group: { _id: '$status', count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
          overdue: [{ $match: { status: 'Pending', dueAt: { $lt: now } } }, { $count: 'count' }],
          upcoming: [{ $match: { status: 'Pending', dueAt: { $gte: now } } }, { $count: 'count' }],
          completedInPeriod: [
            { $match: { status: 'Completed', completedAt: { $gte: from, $lt: to } } },
            { $count: 'count' },
          ],
        },
      },
    ]);
    const byStatus = Object.fromEntries(summary.byStatus.map(({ _id, count }) => [_id, count]));
    return {
      total: Object.values(byStatus).reduce((sum, count) => sum + count, 0),
      byStatus,
      overdue: summary.overdue[0]?.count ?? 0,
      upcoming: summary.upcoming[0]?.count ?? 0,
      completedInPeriod: summary.completedInPeriod[0]?.count ?? 0,
    };
  },
  findVisitorConsent: ({ visitorKeyHash, session }) => {
    const query = VisitorConsent.findOne({ visitorKeyHash }).lean();
    if (session) query.session(session);
    return query;
  },
  createVisitorConsent: (record, session) =>
    VisitorConsent.create([record], { session }).then(([consent]) => consent),
  replaceVisitorConsent: ({ visitorKeyHash, currentRevision, record, session }) =>
    VisitorConsent.findOneAndUpdate(
      { visitorKeyHash, revision: currentRevision, withdrawnAt: { $ne: null } },
      { $set: record, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true, session },
    ).lean(),
  consumeVisitorConsent: ({ visitorKeyHash, proofHash, now, session }) =>
    VisitorConsent.findOneAndUpdate(
      { visitorKeyHash, proofHash, withdrawnAt: null, expiresAt: { $gt: now } },
      { $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    ).lean(),
  withdrawVisitorConsent: ({ visitorKeyHash, proofHash, now, session }) =>
    VisitorConsent.findOneAndUpdate(
      { visitorKeyHash, proofHash, withdrawnAt: null },
      { $set: { withdrawnAt: now }, $inc: { revision: 1 } },
      { returnDocument: 'after', session },
    ).lean(),
  deleteVisitorWebsiteEvents: ({ visitorKeyHash, session }) =>
    Activity.deleteMany({ source: 'Website', visitorKeyHash }, { session }),
  deleteExpiredWebsiteEvents: ({ cutoff, session }) =>
    Activity.deleteMany({ source: 'Website', occurredAt: { $lt: cutoff } }, { session }),
});
