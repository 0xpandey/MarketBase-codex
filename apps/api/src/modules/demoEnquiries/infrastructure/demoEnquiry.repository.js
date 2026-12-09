import { DemoEnquiry } from './demoEnquiry.model.js';
import { DemoEnquiryHistory } from './demoEnquiryHistory.model.js';

export const demoEnquiryRepository = Object.freeze({
  findBySubmissionId: (submissionId, session) => {
    const query = DemoEnquiry.findOne({ submissionId }).lean();
    if (session) query.session(session);
    return query;
  },
  create: (data, session) => DemoEnquiry.create([data], { session }).then(([record]) => record),
  appendHistory: (event, session) => DemoEnquiryHistory.create([event], { session }),
  history: (id) => DemoEnquiryHistory.find({ enquiryId: id }).sort({ createdAt: 1, _id: 1 }).lean(),
  find: (id) => DemoEnquiry.findById(id).lean(),
  list: ({ companyIds, skip, limit }) =>
    DemoEnquiry.find(companyIds ? { companyId: { $in: companyIds } } : {})
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  findById: (id) => DemoEnquiry.findById(id).lean(),
  findByIdInSession: (id, session) => DemoEnquiry.findById(id).session(session).lean(),
  count: (companyIds) =>
    DemoEnquiry.countDocuments(companyIds ? { companyId: { $in: companyIds } } : {}),
  countTracked: () => DemoEnquiry.countDocuments({ visitorKeyHash: { $ne: null } }),
  associate: ({ id, revision, companyId, contactId, note, actorId, at }, session) =>
    DemoEnquiry.findOneAndUpdate(
      { _id: id, revision, companyId: null },
      {
        $set: {
          companyId,
          contactId,
          encryptedVerificationNote: note,
          associatedAt: at,
          associatedById: actorId,
        },
        $inc: { revision: 1 },
      },
      { returnDocument: 'after', runValidators: true, session },
    ).lean(),
});
