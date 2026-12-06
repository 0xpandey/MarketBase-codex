import { createHash, randomBytes } from 'node:crypto';

export const RECOVERY_CODE_COUNT = 10;
const RECOVERY_CODE_PATTERN = /^[A-Za-z0-9_-]{22}$/u;

export function createRecoveryCodes(count = RECOVERY_CODE_COUNT) {
  if (!Number.isInteger(count) || count < 1 || count > 20) {
    throw new TypeError('Recovery code count must be from 1 to 20.');
  }
  const codes = new Set();
  while (codes.size < count) codes.add(randomBytes(16).toString('base64url'));
  return Object.freeze([...codes]);
}

export function hashRecoveryCode(code) {
  if (typeof code !== 'string' || !RECOVERY_CODE_PATTERN.test(code)) return null;
  return createHash('sha256').update(code).digest('hex');
}
