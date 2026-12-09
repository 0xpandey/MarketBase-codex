import { describe, expect, it } from 'vitest';
import { createEnquiryPayloadEncryption } from './enquiryPayloadEncryption.js';

describe('demo enquiry payload encryption', () => {
  it('encrypts the enquiry payload with authenticated encryption at rest', () => {
    const keyring = new Map([['test-key', Buffer.alloc(32, 7)]]);
    const encryption = createEnquiryPayloadEncryption({ keyring, activeKeyId: 'test-key' });
    const payload = { businessEmail: 'asha@northstar.example', message: 'Please call me.' };
    const encrypted = encryption.encrypt(payload);
    expect(JSON.stringify(encrypted)).not.toContain(payload.businessEmail);
    expect(encryption.decrypt(encrypted)).toEqual(payload);
    expect(encryption.fingerprint(payload.businessEmail)).toHaveLength(64);
  });

  it('rejects modified ciphertext and unknown keys', () => {
    const keyring = new Map([['test-key', Buffer.alloc(32, 7)]]);
    const encryption = createEnquiryPayloadEncryption({ keyring, activeKeyId: 'test-key' });
    const encrypted = encryption.encrypt({ name: 'Asha' });
    expect(() => encryption.decrypt({ ...encrypted, ciphertext: 'bm90LXZhbGlk' })).toThrow(
      /could not be decrypted/i,
    );
    expect(() => encryption.decrypt({ ...encrypted, keyId: 'unknown' })).toThrow(
      /could not be decrypted/i,
    );
  });
});
