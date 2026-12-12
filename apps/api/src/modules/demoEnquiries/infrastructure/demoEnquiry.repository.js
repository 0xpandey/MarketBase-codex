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
  find: (id) => DemoEnquiry.findOne({ _id: id, purgedAt: null }).lean(),
  list: ({ companyIds, skip, limit }) =>
    DemoEnquiry.find({ purgedAt: null, ...(companyIds ? { companyId: { $in: companyIds } } : {}) })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  findById: (id) => DemoEnquiry.findOne({ _id: id, purgedAt: null }).lean(),
  findByIdInSession: (id, session) =>
    DemoEnquiry.findOne({ _id: id, purgedAt: null }).session(session).lean(),
  count: (companyIds) =>
    DemoEnquiry.countDocuments({
      purgedAt: null,
      ...(companyIds ? { companyId: { $in: companyIds } } : {}),
    }),
  countTracked: () => DemoEnquiry.countDocuments({ purgedAt: null, visitorKeyHash: { $ne: null } }),
  associate: ({ id, revision, companyId, contactId, note, actorId, at }, session) =>
    DemoEnquiry.findOneAndUpdate(
      { _id: id, revision, companyId: null, purgedAt: null },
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
  removeTrackingAssociations: ({ visitorKeyHash, session }) =>
    DemoEnquiry.updateMany(
      { visitorKeyHash, purgedAt: null },
      { $set: { visitorKeyHash: null, sessionKeyHash: null }, $inc: { revision: 1 } },
      { session },
    ),
  purgeExpired: async ({ cutoff, purgedAt, session }) => {
    const expired = await DemoEnquiry.find({ createdAt: { $lt: cutoff }, purgedAt: null })
      .select('_id')
      .session(session)
      .lean();
    if (!expired.length) return 0;
    const ids = expired.map(({ _id }) => _id);
    await DemoEnquiryHistory.updateMany(
      { enquiryId: { $in: ids }, encryptedNote: { $ne: null } },
      { $set: { encryptedNote: null, redactedAt: purgedAt } },
      { session },
    );
    const result = await DemoEnquiry.updateMany(
      { _id: { $in: ids }, purgedAt: null },
      {
        $set: {
          encryptedPayload: null,
          visitorKeyHash: null,
          sessionKeyHash: null,
          companyCandidateIds: [],
          contactCandidateIds: [],
          encryptedVerificationNote: null,
          purgedAt,
        },
        $inc: { revision: 1 },
      },
      { session },
    );
    return result.modifiedCount ?? 0;
  },
});
