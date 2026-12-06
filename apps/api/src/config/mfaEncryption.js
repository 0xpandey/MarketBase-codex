import { Buffer } from 'node:buffer';

const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/u;
const KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

export function parseMfaEncryptionKeyring(serializedKeyring, activeKeyId) {
  if (typeof serializedKeyring !== 'string' || !serializedKeyring.trim()) {
    throw new TypeError('MFA_ENCRYPTION_KEYS must be a non-empty JSON object.');
  }
  if (typeof activeKeyId !== 'string' || !KEY_ID_PATTERN.test(activeKeyId)) {
    throw new TypeError('MFA_ENCRYPTION_ACTIVE_KEY_ID must be a valid key ID.');
  }

  let parsed;
  try {
    parsed = JSON.parse(serializedKeyring);
  } catch {
    throw new TypeError('MFA_ENCRYPTION_KEYS must be valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('MFA_ENCRYPTION_KEYS must be a JSON object of key IDs and keys.');
  }

  const entries = Object.entries(parsed);
  if (!entries.length) throw new TypeError('MFA_ENCRYPTION_KEYS must contain at least one key.');
  const keyring = new Map();
  for (const [keyId, encodedKey] of entries) {
    if (!KEY_ID_PATTERN.test(keyId)) throw new TypeError('MFA encryption key IDs are invalid.');
    if (typeof encodedKey !== 'string' || !KEY_PATTERN.test(encodedKey)) {
      throw new TypeError(`MFA encryption key "${keyId}" must be unpadded base64url for 32 bytes.`);
    }
    const key = Buffer.from(encodedKey, 'base64url');
    if (key.byteLength !== 32 || key.toString('base64url') !== encodedKey) {
      throw new TypeError(`MFA encryption key "${keyId}" must decode to exactly 32 bytes.`);
    }
    keyring.set(keyId, key);
  }
  if (!keyring.has(activeKeyId)) {
    throw new TypeError('MFA_ENCRYPTION_ACTIVE_KEY_ID must name a configured key.');
  }
  return keyring;
}
