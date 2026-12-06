import { describe, expect, it } from 'vitest';
import {
  createProvisioningUri,
  decodeBase32,
  encodeBase32,
  findMatchingTotpStep,
  generateTotpSecret,
} from './totp.service.js';

describe('authenticator TOTP primitives', () => {
  it('generates a cryptographically random Base32 secret and round-trips Base32 values', () => {
    const first = generateTotpSecret();
    const second = generateTotpSecret();
    expect(first).toMatch(/^[A-Z2-7]+$/u);
    expect(first).not.toBe(second);
    expect(decodeBase32(first)).toHaveLength(20);
    expect(encodeBase32(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(decodeBase32('MZXW6YTBOI').toString()).toBe('foobar');
    expect(() => decodeBase32('INVALID0')).toThrow(TypeError);
  });

  it('matches RFC 6238-compatible 30-second TOTP values within one step and rejects replay', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    const timestep = 59_000;
    const generated = findMatchingTotpStep(secret, '287082', timestep, -1);
    expect(generated).toBe(1);
    expect(findMatchingTotpStep(secret, '287082', timestep, 1)).toBeNull();
    expect(findMatchingTotpStep(secret, 'bad', timestep, -1)).toBeNull();
  });

  it('creates standard authenticator provisioning URIs', () => {
    const uri = createProvisioningUri({ secret: 'JBSWY3DPEHPK3PXP', email: 'rep@example.com' });
    expect(uri).toMatch(/^otpauth:\/\/totp\//u);
    expect(uri).toContain('secret=JBSWY3DPEHPK3PXP');
    expect(uri).toContain('issuer=MarketPulse');
    expect(uri).toContain('algorithm=SHA1');
    expect(uri).toContain('digits=6');
    expect(uri).toContain('period=30');
  });
});
