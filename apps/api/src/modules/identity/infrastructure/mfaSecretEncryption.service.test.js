import { describe, expect, it } from 'vitest';
import { parseMfaEncryptionKeyring } from '../../../config/mfaEncryption.js';
import {
  createMfaSecretEncryptionService,
  MfaSecretDecryptionError,
} from './mfaSecretEncryption.service.js';

const keyOne = Buffer.alloc(32, 1);
const keyTwo = Buffer.alloc(32, 2);

describe('MFA secret encryption', () => {
  it('encrypts and decrypts TOTP secrets with AES-256-GCM and unique 96-bit nonces', () => {
    const service = createMfaSecretEncryptionService({
      keyring: new Map([['key-1', keyOne]]),
      activeKeyId: 'key-1',
    });
    const first = service.encrypt('JBSWY3DPEHPK3PXP', 'user-1');
    const second = service.encrypt('JBSWY3DPEHPK3PXP', 'user-1');
    expect(first).toMatchObject({ keyId: 'key-1' });
    expect(Buffer.from(first.nonce, 'base64url')).toHaveLength(12);
    expect(Buffer.from(first.authTag, 'base64url')).toHaveLength(16);
    expect(first.nonce).not.toBe(second.nonce);
    expect(first.ciphertext).not.toBe('JBSWY3DPEHPK3PXP');
    expect(service.decrypt(first, 'user-1')).toBe('JBSWY3DPEHPK3PXP');
    expect(() => service.decrypt(first, 'another-user')).toThrow(MfaSecretDecryptionError);
  });

  it('rejects authentication-tag or ciphertext tampering and unknown key IDs', () => {
    const service = createMfaSecretEncryptionService({
      keyring: new Map([['key-1', keyOne]]),
      activeKeyId: 'key-1',
    });
    const encrypted = service.encrypt('totp-secret', 'user-2');
    const changedTag = {
      ...encrypted,
      authTag: `${encrypted.authTag[0] === 'A' ? 'B' : 'A'}${encrypted.authTag.slice(1)}`,
    };
    expect(() => service.decrypt(changedTag, 'user-2')).toThrow(MfaSecretDecryptionError);
    const changedCiphertext = {
      ...encrypted,
      ciphertext: `${encrypted.ciphertext[0] === 'A' ? 'B' : 'A'}${encrypted.ciphertext.slice(1)}`,
    };
    expect(() => service.decrypt(changedCiphertext, 'user-2')).toThrow(MfaSecretDecryptionError);
    expect(() => service.decrypt({ ...encrypted, keyId: 'unknown' }, 'user-2')).toThrow(
      MfaSecretDecryptionError,
    );
  });

  it('decrypts old key IDs during rotation and encrypts new secrets with the active key', () => {
    const oldWriter = createMfaSecretEncryptionService({
      keyring: new Map([['key-old', keyOne]]),
      activeKeyId: 'key-old',
    });
    const oldValue = oldWriter.encrypt('old-secret', 'user-3');
    const rotated = createMfaSecretEncryptionService({
      keyring: new Map([
        ['key-old', keyOne],
        ['key-new', keyTwo],
      ]),
      activeKeyId: 'key-new',
    });
    expect(rotated.decrypt(oldValue, 'user-3')).toBe('old-secret');
    const newValue = rotated.encrypt('new-secret', 'user-3');
    expect(newValue.keyId).toBe('key-new');
    expect(rotated.decrypt(newValue, 'user-3')).toBe('new-secret');
    const rewrapped = rotated.reencrypt(oldValue, 'user-3');
    expect(rewrapped.keyId).toBe('key-new');
    expect(rotated.decrypt(rewrapped, 'user-3')).toBe('old-secret');
  });

  it('rejects missing, malformed, and incomplete key configuration', () => {
    expect(() =>
      createMfaSecretEncryptionService({ keyring: new Map(), activeKeyId: 'key-1' }),
    ).toThrow(/keyring is required/u);
    expect(() =>
      createMfaSecretEncryptionService({
        keyring: new Map([['key-1', Buffer.alloc(16)]]),
        activeKeyId: 'key-1',
      }),
    ).toThrow(/exactly 32 bytes/u);
    expect(() =>
      createMfaSecretEncryptionService({
        keyring: new Map([['key-1', keyOne]]),
        activeKeyId: 'missing',
      }),
    ).toThrow(/active MFA encryption key ID/u);
    expect(() => parseMfaEncryptionKeyring(undefined, 'key-1')).toThrow(/non-empty JSON/u);
    expect(() => parseMfaEncryptionKeyring('{bad', 'key-1')).toThrow(/valid JSON/u);
    expect(() =>
      parseMfaEncryptionKeyring(JSON.stringify({ 'key-1': 'not-a-key' }), 'key-1'),
    ).toThrow(/32 bytes/u);
  });
});
