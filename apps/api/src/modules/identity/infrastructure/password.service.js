import bcrypt from 'bcrypt';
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
  return Object.freeze({
    async hash(password) {
      return bcrypt.hash(validatePassword(password), rounds);
    },
    async verify(password, passwordHash) {
      if (typeof password !== 'string' || typeof passwordHash !== 'string') return false;
      try {
        validatePassword(password);
      } catch {
        return false;
      }
      return bcrypt.compare(password, passwordHash);
    },
  });
}

export const passwordService = createPasswordService();
