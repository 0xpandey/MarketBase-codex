import { Activity } from './activity.model.js';
import { ActivityHistory } from './activityHistory.model.js';

export const activityRepository = Object.freeze({
  create: (data, session) => Activity.create([data], { session }).then(([activity]) => activity),
  find: (id) => Activity.findById(id).lean(),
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
