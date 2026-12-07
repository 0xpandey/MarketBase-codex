import { describe, expect, it } from 'vitest';
import { normalizeCompanyName, normalizeWebsite } from './companyNormalization.js';

describe('company normalization', () => {
  it('normalizes Unicode, case, and whitespace but preserves punctuation', () => {
    expect(normalizeCompanyName('  Ａcme   Gems,  Inc. ')).toBe('acme gems, inc.');
    expect(normalizeCompanyName('A.C.M.E!')).toBe('a.c.m.e!');
  });
  it('normalizes domains with optional schemes, www, IDNs, and trailing DNS dots', () => {
    expect(normalizeWebsite('WWW.Example.COM./path?q=1#x')).toEqual({
      website: 'https://www.example.com/path?q=1#x',
      domain: 'example.com',
    });
    expect(normalizeWebsite('https://bücher.de/about').domain).toBe('xn--bcher-kva.de');
    expect(normalizeWebsite('http://example.com').domain).toBe('example.com');
  });
  it.each([
    'not a domain',
    'localhost',
    'https://',
    'javascript:alert(1)',
    'https://user:pass@example.com',
  ])('rejects malformed website %s', (value) => {
    expect(() => normalizeWebsite(value)).toThrow(TypeError);
  });
});
