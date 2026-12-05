import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { validatePassword } from '../domain/passwordPolicy.js';

const DEFAULT_SALT_ROUNDS = 12;

function resolveSaltRounds(value) {
  const rounds = Number(value);
  if (!Number.isInteger(rounds) || rounds < 10 || rounds > 15) {
    throw new TypeError('BCRYPT_SALT_ROUNDS must be an integer from 10 to 15.');
  }
  return rounds;
}

export function createPasswordService({
  saltRounds = process.env.BCRYPT_SALT_ROUNDS ?? DEFAULT_SALT_ROUNDS,
} = {}) {
  const rounds = resolveSaltRounds(saltRounds);
  const dummyPassword = randomBytes(32).toString('base64url');
  const dummyHash = bcrypt.hash(dummyPassword, rounds);
  return Object.freeze({
    async hash(password) {
      return bcrypt.hash(validatePassword(password), rounds);
    },
    async verify(password, passwordHash) {
      const hasValidHash =
        typeof passwordHash === 'string' &&
        /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/u.test(passwordHash);
      const expectedHash = hasValidHash ? passwordHash : await dummyHash;
      let validPassword = true;
      try {
        validatePassword(password);
      } catch {
        validPassword = false;
      }
      const candidate = validPassword ? password : dummyPassword;
      const matches = await bcrypt.compare(candidate, expectedHash);
      return validPassword && hasValidHash && matches;
    },
  });
}

export const passwordService = createPasswordService();
