import { createHash } from 'node:crypto';

export function hashVisitorIdentity(value) {
  return createHash('sha256').update(value).digest('hex');
}
