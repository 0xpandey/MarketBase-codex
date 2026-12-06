import pino from 'pino';
import { env } from '../../config/env.js';

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers.x-csrf-token',
      '*.password',
      '*.passwordHash',
      '*.token',
      '*.tokenHash',
      '*.accessToken',
      '*.refreshToken',
      '*.csrfToken',
      '*.secret',
      '*.csrfSecret',
      '*.jwtAccessSecret',
      '*.mfaSecret',
      '*.recoveryCode',
      '*.recoveryCodes',
      '*.recoveryCodeHashes',
      '*.challengeToken',
      '*.totpCode',
      '*.mfaCode',
      '*.authTag',
      '*.ciphertext',
      '*.nonce',
      '*.encryptionKey',
      '*.apiKey',
      'res.headers.set-cookie',
    ],
    censor: '[REDACTED]',
  },
});
