import { describe, expect, it } from 'vitest';
import { envSchema } from './env.js';

describe('API environment validation', () => {
  it('applies the documented local defaults', () => {
    const result = envSchema.safeParse({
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
      LOGIN_MAX_FAILURES_PER_EMAIL: '20',
      LOGIN_MAX_FAILURES_PER_IP: '40',
    });
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      LOGIN_MAX_FAILURES_PER_EMAIL: 20,
      LOGIN_MAX_FAILURES_PER_IP: 40,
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
});
