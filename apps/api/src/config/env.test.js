import { describe, expect, it } from 'vitest';
import { envSchema } from './env.js';

describe('API environment validation', () => {
  it('applies the documented local defaults', () => {
    const result = envSchema.safeParse({});
    expect(result.success).toBe(true);
    expect(result.data.API_PORT).toBe(5000);
  });

  it('rejects invalid ports and log levels with field details', () => {
    const result = envSchema.safeParse({ API_PORT: '70000', LOG_LEVEL: 'verbose' });
    expect(result.success).toBe(false);
    expect(result.error.issues.map((issue) => issue.path[0])).toEqual(['API_PORT', 'LOG_LEVEL']);
  });
});
