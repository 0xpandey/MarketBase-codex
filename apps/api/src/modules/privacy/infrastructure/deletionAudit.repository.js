import { DeletionAudit } from './deletionAudit.model.js';

export const deletionAuditRepository = Object.freeze({
  append: (entry, session) => DeletionAudit.create([entry], { session }),
});
