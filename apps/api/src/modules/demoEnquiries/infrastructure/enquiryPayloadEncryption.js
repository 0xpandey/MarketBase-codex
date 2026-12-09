import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { Buffer } from 'node:buffer';

const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const AAD = Buffer.from('marketpulse:demo-enquiry:v1', 'utf8');

export function createEnquiryPayloadEncryption({ keyring, activeKeyId }) {
  if (!(keyring instanceof Map) || !keyring.has(activeKeyId)) {
    throw new TypeError('Demo enquiry encryption requires a configured keyring.');
  }
  const keys = new Map(
    [...keyring].map(([id, key]) => [
      id,
      createHmac('sha256', key).update('marketpulse:demo-enquiry:v1').digest(),
    ]),
  );

  function encrypt(value) {
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv('aes-256-gcm', keys.get(activeKeyId), nonce);
    cipher.setAAD(AAD);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(value), 'utf8'),
      cipher.final(),
    ]);
    return {
      keyId: activeKeyId,
      nonce: nonce.toString('base64url'),
      authTag: cipher.getAuthTag().toString('base64url'),
      ciphertext: ciphertext.toString('base64url'),
    };
  }

  function decrypt(record) {
    const key = keys.get(record?.keyId);
    if (!key) throw new TypeError('Demo enquiry payload could not be decrypted.');
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(record.nonce, 'base64url'));
      decipher.setAAD(AAD);
      decipher.setAuthTag(Buffer.from(record.authTag, 'base64url'));
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(record.ciphertext, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
      return JSON.parse(plaintext);
    } catch {
      throw new TypeError('Demo enquiry payload could not be decrypted.');
    }
  }

  return Object.freeze({
    encrypt,
    decrypt,
    fingerprint: (value) => createHmac('sha256', keys.get(activeKeyId)).update(value).digest('hex'),
  });
}
