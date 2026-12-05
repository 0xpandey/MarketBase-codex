import dotenv from 'dotenv';
import { z } from 'zod';
import { fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';
import { DEFAULT_LOGIN_RATE_LIMITS } from '../shared/loginRateLimits.js';

dotenv.config({ path: fileURLToPath(new URL('../../../../.env', import.meta.url)) });

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_HOST: z.string().min(1).default('127.0.0.1'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/marketpulse'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    JWT_ACCESS_SECRET: z.string().optional(),
    CSRF_SECRET: z.string().optional(),
    JWT_ISSUER: z.string().min(1).default('marketpulse-api'),
    JWT_AUDIENCE: z.string().min(1).default('marketpulse-web'),
    CORS_ALLOWED_ORIGINS: z.string().optional(),
    LOGIN_MAX_FAILURES_PER_EMAIL: z.coerce
      .number()
      .int()
      .positive()
      .default(DEFAULT_LOGIN_RATE_LIMITS.identifier),
    LOGIN_MAX_FAILURES_PER_IP: z.coerce
      .number()
      .int()
      .positive()
      .default(DEFAULT_LOGIN_RATE_LIMITS.ip),
  })
  .superRefine((config, context) => {
    for (const key of ['JWT_ACCESS_SECRET', 'CSRF_SECRET']) {
      const secret = config[key];
      if (secret && Buffer.byteLength(secret, 'utf8') < 32) {
        context.addIssue({
          code: 'custom',
          path: [key],
          message: 'must contain at least 32 UTF-8 bytes',
        });
      }
    }
    if (config.NODE_ENV === 'production' && !config.CORS_ALLOWED_ORIGINS?.trim()) {
      context.addIssue({
        code: 'custom',
        path: ['CORS_ALLOWED_ORIGINS'],
        message: 'must list one or more exact origins in production',
      });
    }
    if (config.CORS_ALLOWED_ORIGINS?.trim()) {
      for (const origin of config.CORS_ALLOWED_ORIGINS.split(',').map((value) => value.trim())) {
        try {
          const parsedOrigin = new URL(origin);
          const secure = parsedOrigin.protocol === 'https:';
          const localHttp = config.NODE_ENV !== 'production' && parsedOrigin.protocol === 'http:';
          if (parsedOrigin.origin !== origin || (!secure && !localHttp))
            throw new Error('invalid origin');
        } catch {
          context.addIssue({
            code: 'custom',
            path: ['CORS_ALLOWED_ORIGINS'],
            message: 'must contain exact HTTP(S) origins without paths or wildcards',
          });
          break;
        }
      }
    }
  });

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid API environment configuration: ${details}`);
}

const runtimeConfig = parsed.data;
if (runtimeConfig.NODE_ENV === 'test') {
  runtimeConfig.JWT_ACCESS_SECRET ??= 'test-only-access-secret-with-32-bytes-minimum';
  runtimeConfig.CSRF_SECRET ??= 'test-only-csrf-secret-with-32-bytes-minimum';
}

export const env = Object.freeze(runtimeConfig);
