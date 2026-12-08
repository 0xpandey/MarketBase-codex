const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/iu;

export function createOwnershipHistoryBackfill({ companies, ownershipEvents, employeeDirectory }) {
  return Object.freeze({
    async run({ dryRun = true, batchSize = 200 } = {}) {
      let afterId;
      let scanned = 0;
      let inserted = 0;
      let alreadyPresent = 0;
      let revisionsInitialized = 0;
      const invalidReferences = [];
      while (true) {
        const records = await companies.listForOwnershipBackfill({ afterId, limit: batchSize });
        if (!records.length) break;
        afterId = records.at(-1)._id;
        scanned += records.length;
        const ids = [
          ...new Set(
            records.flatMap((record) =>
              [record.assignedRepId, record.createdById]
                .filter(Boolean)
                .map(String)
                .filter((id) => OBJECT_ID_PATTERN.test(id)),
            ),
          ),
        ];
        const projections = await employeeDirectory.getSafeUserProjections(ids);
        const users = new Map(projections.map((user) => [user.id, user]));
        for (const record of records) {
          const companyId = String(record._id);
          const repId = record.assignedRepId ? String(record.assignedRepId) : null;
          const creatorId = record.createdById ? String(record.createdById) : null;
          const invalidAssignedRepReference = Boolean(repId && !OBJECT_ID_PATTERN.test(repId));
          const invalidCreatorReference = Boolean(creatorId && !OBJECT_ID_PATTERN.test(creatorId));
          const rep = repId ? users.get(repId) : null;
          const creator = creatorId ? users.get(creatorId) : null;
          if (record.revision === undefined) {
            if (!dryRun) await companies.setRevisionIfMissing(record._id);
            revisionsInitialized++;
          }
          if (
            !repId ||
            invalidAssignedRepReference ||
            rep?.role !== 'Sales Representative' ||
            !creatorId ||
            invalidCreatorReference ||
            !creator
          ) {
            invalidReferences.push({
              companyId,
              missingAssignedRep: !repId || (!invalidAssignedRepReference && !rep),
              assignedRepRoleInvalid: Boolean(rep && rep.role !== 'Sales Representative'),
              invalidAssignedRepReference,
              missingCreator: !creatorId || (!invalidCreatorReference && !creator),
              invalidCreatorReference,
            });
            continue;
          }
          if (!(record.createdAt instanceof Date) || Number.isNaN(record.createdAt.valueOf())) {
            invalidReferences.push({ companyId, invalidCreatedAt: true });
            continue;
          }
          if (await ownershipEvents.hasInitial(record._id)) alreadyPresent++;
          else if (dryRun) inserted++;
          else {
            await ownershipEvents.appendInitialIfAbsent({
              companyId: record._id,
              previousRepId: null,
              newRepId: record.assignedRepId,
              eventType: 'INITIAL_ASSIGNMENT',
              performedById: record.createdById,
              createdAt: record.createdAt,
            });
            inserted++;
          }
        }
        if (records.length < batchSize) break;
      }
      return { dryRun, scanned, inserted, alreadyPresent, revisionsInitialized, invalidReferences };
    },
  });
}
