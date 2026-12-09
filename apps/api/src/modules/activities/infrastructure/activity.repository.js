import { Activity } from './activity.model.js';
import { ActivityHistory } from './activityHistory.model.js';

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
});
