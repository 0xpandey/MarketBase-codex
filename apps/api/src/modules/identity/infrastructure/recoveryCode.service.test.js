import { describe, expect, it } from 'vitest';
import { createRecoveryCodes, hashRecoveryCode } from './recoveryCode.service.js';

describe('MFA recovery codes', () => {
  it('generates unique high-entropy codes and stores only SHA-256 digests', () => {
    const codes = createRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[A-Za-z0-9_-]{22}$/u);
      expect(hashRecoveryCode(code)).toMatch(/^[a-f\d]{64}$/u);
      expect(hashRecoveryCode(code)).not.toBe(code);
    }
    expect(hashRecoveryCode('invalid')).toBeNull();
  });
});
