import { describe, expect, it } from 'vitest';
import { envSchema } from './env.js';

describe('API environment validation', () => {
  it('applies the documented local defaults', () => {
    const result = envSchema.safeParse({
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: 'test-access-secret-with-at-least-32-bytes',
      CSRF_SECRET: 'test-csrf-secret-with-at-least-32-bytes',
    });
    expect(result.success).toBe(true);
    expect(result.data.API_PORT).toBe(5000);
    expect(result.data.LOGIN_MAX_FAILURES_PER_EMAIL).toBe(15);
    expect(result.data.LOGIN_MAX_FAILURES_PER_IP).toBe(30);
  });

  it('rejects invalid ports and log levels with field details', () => {
    const result = envSchema.safeParse({
      NODE_ENV: 'test',
      API_PORT: '70000',
      LOG_LEVEL: 'verbose',
      JWT_ACCESS_SECRET: 'test-access-secret-with-at-least-32-bytes',
      CSRF_SECRET: 'test-csrf-secret-with-at-least-32-bytes',
    });
    expect(result.success).toBe(false);
    expect(result.error.issues.map((issue) => issue.path[0])).toEqual(['API_PORT', 'LOG_LEVEL']);
  });

  it('allows operators to configure both login failure thresholds', () => {
    const result = envSchema.safeParse({
      NODE_ENV: 'test',
      LOGIN_MAX_FAILURES_PER_EMAIL: '20',
      LOGIN_MAX_FAILURES_PER_IP: '40',
    });
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      LOGIN_MAX_FAILURES_PER_EMAIL: 20,
      LOGIN_MAX_FAILURES_PER_IP: 40,
    });
  });

  it('allows operators to configure public token, IP, and window limits', () => {
    const result = envSchema.safeParse({
      NODE_ENV: 'test',
      PUBLIC_TOKEN_MAX_FAILURES_PER_TOKEN: '12',
      PUBLIC_TOKEN_MAX_FAILURES_PER_IP: '35',
      PUBLIC_TOKEN_RATE_LIMIT_WINDOW_SECONDS: '600',
    });
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      PUBLIC_TOKEN_MAX_FAILURES_PER_TOKEN: 12,
      PUBLIC_TOKEN_MAX_FAILURES_PER_IP: 35,
      PUBLIC_TOKEN_RATE_LIMIT_WINDOW_SECONDS: 600,
    });
  });

  it('requires secrets and exact secure origins for production', () => {
    const missingConfig = envSchema.safeParse({ NODE_ENV: 'production' });
    expect(missingConfig.success).toBe(false);
    const invalidOrigin = envSchema.safeParse({
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'x'.repeat(32),
      CSRF_SECRET: 'y'.repeat(32),
      CORS_ALLOWED_ORIGINS: '*',
    });
    expect(invalidOrigin.success).toBe(false);
  });

  it('requires a valid MongoDB URI and trusted HTTPS proxy hop for production', () => {
    const key = Buffer.alloc(32, 9).toString('base64url');
    const valid = envSchema.safeParse({
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'x'.repeat(32),
      CSRF_SECRET: 'y'.repeat(32),
      MONGODB_URI: 'mongodb://user:password@localhost:27017/marketpulse?authSource=admin',
      CORS_ALLOWED_ORIGINS: 'https://crm.example.test',
      TRUST_PROXY_HOPS: '1',
      MFA_ENCRYPTION_KEYS: JSON.stringify({ 'mfa-prod': key }),
      MFA_ENCRYPTION_ACTIVE_KEY_ID: 'mfa-prod',
    });
    expect(valid.success).toBe(true);
    expect(
      envSchema.safeParse({
        NODE_ENV: 'production',
        MONGODB_URI: 'not-a-mongodb-uri',
        TRUST_PROXY_HOPS: 0,
      }).success,
    ).toBe(false);
  });

  it('requires a complete MFA keyring outside tests and validates key lengths and active IDs', () => {
    expect(envSchema.safeParse({ NODE_ENV: 'development' }).success).toBe(false);
    const key = Buffer.alloc(32, 7).toString('base64url');
    const valid = envSchema.safeParse({
      NODE_ENV: 'development',
      MFA_ENCRYPTION_KEYS: JSON.stringify({ 'mfa-key-1': key }),
      MFA_ENCRYPTION_ACTIVE_KEY_ID: 'mfa-key-1',
    });
    expect(valid.success).toBe(true);
    expect(
      envSchema.safeParse({
        NODE_ENV: 'development',
        MFA_ENCRYPTION_KEYS: JSON.stringify({ 'mfa-key-1': 'invalid' }),
        MFA_ENCRYPTION_ACTIVE_KEY_ID: 'missing',
      }).success,
    ).toBe(false);
  });
});
