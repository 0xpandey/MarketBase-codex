import dotenv from 'dotenv';
import { z } from 'zod';
import { fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { DEFAULT_LOGIN_RATE_LIMITS } from '../shared/loginRateLimits.js';
import { DEFAULT_PUBLIC_CREDENTIAL_RATE_LIMITS } from '../shared/publicCredentialRateLimits.js';
import { parseMfaEncryptionKeyring } from './mfaEncryption.js';

dotenv.config({ path: fileURLToPath(new URL('../../../../.env', import.meta.url)) });

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_HOST: z.string().min(1).default('127.0.0.1'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGODB_URI: z.string().min(1).optional(),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
    PUBLIC_COLLECTION_ENABLED: z.enum(['true', 'false']).optional(),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    JWT_ACCESS_SECRET: z.string().optional(),
    CSRF_SECRET: z.string().optional(),
    JWT_ISSUER: z.string().min(1).default('marketpulse-api'),
    JWT_AUDIENCE: z.string().min(1).default('marketpulse-web'),
    CORS_ALLOWED_ORIGINS: z.string().optional(),
    MFA_ENCRYPTION_KEYS: z.string().optional(),
    MFA_ENCRYPTION_ACTIVE_KEY_ID: z.string().optional(),
    MFA_CHALLENGE_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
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
    PUBLIC_TOKEN_MAX_FAILURES_PER_TOKEN: z.coerce
      .number()
      .int()
      .positive()
      .default(DEFAULT_PUBLIC_CREDENTIAL_RATE_LIMITS.token),
    PUBLIC_TOKEN_MAX_FAILURES_PER_IP: z.coerce
      .number()
      .int()
      .positive()
      .default(DEFAULT_PUBLIC_CREDENTIAL_RATE_LIMITS.ip),
    PUBLIC_TOKEN_RATE_LIMIT_WINDOW_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .default(DEFAULT_PUBLIC_CREDENTIAL_RATE_LIMITS.windowMs / 1000),
  })
  .superRefine((config, context) => {
    const hasMfaKeys = Boolean(config.MFA_ENCRYPTION_KEYS || config.MFA_ENCRYPTION_ACTIVE_KEY_ID);
    if (config.NODE_ENV !== 'test' || hasMfaKeys) {
      try {
        parseMfaEncryptionKeyring(config.MFA_ENCRYPTION_KEYS, config.MFA_ENCRYPTION_ACTIVE_KEY_ID);
      } catch (error) {
        context.addIssue({
          code: 'custom',
          path: [
            error.message.startsWith('MFA_ENCRYPTION_ACTIVE_KEY_ID')
              ? 'MFA_ENCRYPTION_ACTIVE_KEY_ID'
              : 'MFA_ENCRYPTION_KEYS',
          ],
          message: error.message,
        });
      }
    }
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
    if (config.NODE_ENV === 'production') {
      for (const key of ['JWT_ACCESS_SECRET', 'CSRF_SECRET', 'MONGODB_URI']) {
        if (!config[key]?.trim())
          context.addIssue({ code: 'custom', path: [key], message: 'is required in production' });
      }
      if (config.TRUST_PROXY_HOPS < 1) {
        context.addIssue({
          code: 'custom',
          path: ['TRUST_PROXY_HOPS'],
          message: 'must be at least 1 behind the required HTTPS reverse proxy',
        });
      }
      if (config.MONGODB_URI) {
        try {
          const databaseUri = new URL(config.MONGODB_URI);
          if (!['mongodb:', 'mongodb+srv:'].includes(databaseUri.protocol) || !databaseUri.hostname)
            throw new Error('invalid database URI');
        } catch {
          context.addIssue({
            code: 'custom',
            path: ['MONGODB_URI'],
            message: 'must be a valid MongoDB connection URI',
          });
        }
      }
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
runtimeConfig.MONGODB_URI ??= 'mongodb://127.0.0.1:27017/marketpulse';
runtimeConfig.PUBLIC_COLLECTION_ENABLED =
  runtimeConfig.PUBLIC_COLLECTION_ENABLED === undefined
    ? runtimeConfig.NODE_ENV !== 'production'
    : runtimeConfig.PUBLIC_COLLECTION_ENABLED === 'true';
if (runtimeConfig.NODE_ENV === 'test' && !runtimeConfig.MFA_ENCRYPTION_KEYS) {
  runtimeConfig.MFA_ENCRYPTION_ACTIVE_KEY_ID = 'test-ephemeral';
  runtimeConfig.MFA_ENCRYPTION_KEYRING = new Map([['test-ephemeral', randomBytes(32)]]);
} else {
  runtimeConfig.MFA_ENCRYPTION_KEYRING = parseMfaEncryptionKeyring(
    runtimeConfig.MFA_ENCRYPTION_KEYS,
    runtimeConfig.MFA_ENCRYPTION_ACTIVE_KEY_ID,
  );
}
delete runtimeConfig.MFA_ENCRYPTION_KEYS;
if (runtimeConfig.NODE_ENV === 'test') {
  runtimeConfig.JWT_ACCESS_SECRET ??= 'test-only-access-secret-with-32-bytes-minimum';
  runtimeConfig.CSRF_SECRET ??= 'test-only-csrf-secret-with-32-bytes-minimum';
}

export const env = Object.freeze(runtimeConfig);
