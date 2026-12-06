import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const NONCE_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/u;

export class MfaSecretDecryptionError extends Error {
  constructor() {
    super('Stored MFA secret could not be decrypted.');
    this.name = 'MfaSecretDecryptionError';
  }
}

function decodeBase64Url(value, expectedLength) {
  if (typeof value !== 'string' || !BASE64URL_PATTERN.test(value)) return null;
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.toString('base64url') !== value) return null;
  if (expectedLength !== undefined && decoded.byteLength !== expectedLength) return null;
  return decoded;
}

function additionalData(context) {
  if (typeof context !== 'string' || !context || context.length > 256) {
    throw new TypeError('MFA secret encryption requires a valid context.');
  }
  return Buffer.from(`marketpulse:mfa-totp:${context}`, 'utf8');
}

export function createMfaSecretEncryptionService({ keyring, activeKeyId }) {
  if (!(keyring instanceof Map) || !keyring.size) {
    throw new TypeError('A configured MFA encryption keyring is required.');
  }
  const validatedKeys = new Map();
  for (const [keyId, key] of keyring) {
    if (typeof keyId !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/u.test(keyId)) {
      throw new TypeError('MFA encryption key IDs are invalid.');
    }
    if (!Buffer.isBuffer(key)) {
      throw new TypeError(
        `MFA encryption key "${keyId}" must be decoded from environment configuration.`,
      );
    }
    const keyBuffer = Buffer.from(key);
    if (keyBuffer.byteLength !== 32) {
      throw new TypeError(`MFA encryption key "${keyId}" must contain exactly 32 bytes.`);
    }
    validatedKeys.set(keyId, keyBuffer);
  }
  if (typeof activeKeyId !== 'string' || !validatedKeys.has(activeKeyId)) {
    throw new TypeError('The active MFA encryption key ID is not configured.');
  }

  function encrypt(secret, context) {
    if (typeof secret !== 'string' || !secret) throw new TypeError('MFA secret is required.');
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv('aes-256-gcm', validatedKeys.get(activeKeyId), nonce);
    cipher.setAAD(additionalData(context));
    const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return Object.freeze({
      ciphertext: ciphertext.toString('base64url'),
      nonce: nonce.toString('base64url'),
      authTag: cipher.getAuthTag().toString('base64url'),
      keyId: activeKeyId,
    });
  }

  function decrypt(encryptedSecret, context) {
    const key = validatedKeys.get(encryptedSecret?.keyId);
    const nonce = decodeBase64Url(encryptedSecret?.nonce, NONCE_BYTES);
    const authTag = decodeBase64Url(encryptedSecret?.authTag, AUTH_TAG_BYTES);
    const ciphertext = decodeBase64Url(encryptedSecret?.ciphertext);
    if (!key || !nonce || !authTag || !ciphertext) throw new MfaSecretDecryptionError();

    try {
      const decipher = createDecipheriv('aes-256-gcm', key, nonce);
      decipher.setAAD(additionalData(context));
      decipher.setAuthTag(authTag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    } catch {
      throw new MfaSecretDecryptionError();
    }
  }

  return Object.freeze({
    encrypt,
    decrypt,
    reencrypt(encryptedSecret, context) {
      return encrypt(decrypt(encryptedSecret, context), context);
    },
    activeKeyId,
  });
}
