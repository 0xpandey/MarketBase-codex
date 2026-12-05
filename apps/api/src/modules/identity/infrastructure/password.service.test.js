import { describe, expect, it } from 'vitest';
import { createPasswordService } from './password.service.js';

describe('Identity password service', () => {
  const passwords = createPasswordService({ saltRounds: 10 });

  it('hashes and verifies passwords without returning plaintext', async () => {
    const plaintext = 'A secure passphrase 2026';
    const hash = await passwords.hash(plaintext);
    expect(hash).not.toBe(plaintext);
    expect(hash).toMatch(/^\$2[aby]\$10\$/u);
    await expect(passwords.verify(plaintext, hash)).resolves.toBe(true);
    await expect(passwords.verify('A different passphrase 2026', hash)).resolves.toBe(false);
  });

  it('enforces a centralized, bounded password policy', async () => {
    await expect(passwords.hash('short')).rejects.toThrow(/at least 12 characters/u);
    await expect(passwords.hash('x'.repeat(73))).rejects.toThrow(/72 UTF-8 bytes/u);
    const validHash = await passwords.hash('A secure passphrase 2026');
    await expect(passwords.verify('x'.repeat(73), validHash)).resolves.toBe(false);
  });

  it('validates the configurable bcrypt work factor', () => {
    expect(() => createPasswordService({ saltRounds: 9 })).toThrow(/10 to 15/u);
    expect(() => createPasswordService({ saltRounds: 16 })).toThrow(/10 to 15/u);
  });
});
