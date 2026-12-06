import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const SECRET_BYTES = 20;

export function encodeBase32(bytes) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function decodeBase32(value) {
  if (typeof value !== 'string' || !/^[A-Z2-7]+$/u.test(value)) {
    throw new TypeError('Invalid authenticator secret.');
  }
  let bits = 0;
  let buffer = 0;
  const output = [];
  for (const character of value) {
    buffer = (buffer << 5) | BASE32_ALPHABET.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0) {
    throw new TypeError('Invalid authenticator secret.');
  }
  return Buffer.from(output);
}

export function generateTotpSecret() {
  return encodeBase32(randomBytes(SECRET_BYTES));
}

function hotp(secretBytes, timeStep) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(timeStep));
  const digest = createHmac('sha1', secretBytes).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

function sameCode(left, right) {
  const leftBuffer = Buffer.from(left, 'ascii');
  const rightBuffer = Buffer.from(right, 'ascii');
  return (
    leftBuffer.byteLength === rightBuffer.byteLength && timingSafeEqual(leftBuffer, rightBuffer)
  );
}

export function findMatchingTotpStep(secret, code, now = Date.now(), lastAcceptedStep = -1) {
  if (typeof code !== 'string' || !/^\d{6}$/u.test(code)) return null;
  let secretBytes;
  try {
    secretBytes = decodeBase32(secret);
  } catch {
    return null;
  }
  const currentStep = Math.floor(now / (TOTP_PERIOD_SECONDS * 1000));
  let matched = null;
  for (const step of [currentStep - 1, currentStep, currentStep + 1]) {
    if (step < 0 || step <= lastAcceptedStep) continue;
    if (sameCode(hotp(secretBytes, step), code) && (matched === null || step > matched)) {
      matched = step;
    }
  }
  return matched;
}

export function createProvisioningUri({ secret, email }) {
  if (typeof email !== 'string' || !email) throw new TypeError('An account email is required.');
  const issuer = 'MarketPulse';
  const label = `${issuer}:${email}`;
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`;
}

export const TOTP_CONFIGURATION = Object.freeze({
  periodSeconds: TOTP_PERIOD_SECONDS,
  digits: TOTP_DIGITS,
});
