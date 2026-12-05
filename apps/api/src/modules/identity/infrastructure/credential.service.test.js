import { describe, expect, it } from 'vitest';
import { createCredentialService } from './credential.service.js';

describe('identity credential primitives', () => {
  const credentials = createCredentialService('test-csrf-secret-at-least-32-bytes-long');

  it('creates opaque 256-bit refresh credentials and stores only a SHA-256 hash', () => {
    const first = credentials.createRefreshToken();
    const second = credentials.createRefreshToken();
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(first.token).not.toBe(second.token);
    expect(first.hash).toMatch(/^[a-f\d]{64}$/u);
    expect(first.hash).not.toBe(first.token);
    expect(credentials.hashRefreshToken(first.token)).toBe(first.hash);
    expect(credentials.hashRefreshToken('malformed')).toBeNull();
  });

  it('creates high-entropy single-use credentials and hashes them without retaining the raw value', () => {
    const first = credentials.createOneTimeToken();
    const second = credentials.createOneTimeToken();
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(first.token).not.toBe(second.token);
    expect(first.hash).toMatch(/^[a-f\d]{64}$/u);
    expect(first.hash).not.toBe(first.token);
    expect(credentials.hashOneTimeToken(first.token)).toBe(first.hash);
    expect(credentials.hashOneTimeToken('malformed')).toBeNull();
  });

  it('issues and verifies signed double-submit CSRF values', () => {
    const token = credentials.createCsrfToken();
    expect(credentials.verifyCsrfToken(token, token)).toBe(true);
    expect(credentials.verifyCsrfToken(token, `${token}x`)).toBe(false);
    expect(credentials.verifyCsrfToken(token, 'random.value')).toBe(false);
    expect(credentials.verifyCsrfToken('', '')).toBe(false);
  });
});
