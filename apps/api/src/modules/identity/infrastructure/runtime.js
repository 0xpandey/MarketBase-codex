import { createAuthenticationService } from '../application/authentication.js';
import { createEmployeeCredentialsService } from '../application/employeeCredentials.js';
import { DEFAULT_LOGIN_RATE_LIMITS } from '../../../shared/loginRateLimits.js';
import { createLoginRateLimiter } from '../application/loginRateLimiter.js';
import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';
import { passwordService } from './password.service.js';
import { userRepository } from './user.repository.js';
import { sessionRepository } from './session.repository.js';
import { oneTimeTokenRepository } from './oneTimeToken.repository.js';
import { createAccessTokenService } from './accessToken.service.js';
import { createCredentialService } from './credential.service.js';

export function createIdentityRuntime({ config, logger, clock = () => Date.now() }) {
  const credentials = createCredentialService(config?.CSRF_SECRET);
  const accessTokens = createAccessTokenService({
    secret: config?.JWT_ACCESS_SECRET,
    issuer: config?.JWT_ISSUER,
    audience: config?.JWT_AUDIENCE,
    clock: () => new Date(clock()),
  });
  if (!logger || typeof logger.info !== 'function') {
    throw new TypeError('An API logger is required for security-event recording.');
  }

  const securityEvents = Object.freeze({
    async record(event) {
      const entry = { securityEvent: event.type };
      if (event.identifier) entry.accountRef = credentials.hashSecurityIdentifier(event.identifier);
      if (event.sessionId) entry.sessionId = event.sessionId;
      if (event.requestId) entry.requestId = event.requestId;
      if (event.dimension) entry.rateLimitDimension = event.dimension;
      if (event.actorId) entry.actorId = event.actorId;
      if (event.userId) entry.userId = event.userId;
      if (event.action) entry.action = event.action;
      if (event.outcome) entry.outcome = event.outcome;
      if (Number.isInteger(event.count)) entry.count = event.count;
      entry.eventAt = new Date(clock()).toISOString();
      logger.info(entry, 'Identity security event');
    },
  });
  const auth = createAuthenticationService({
    users: userRepository,
    sessions: sessionRepository,
    passwords: passwordService,
    credentials,
    accessTokens,
    securityEvents,
    clock,
  });
  const employeeCredentials = createEmployeeCredentialsService({
    users: userRepository,
    tokens: oneTimeTokenRepository,
    sessions: sessionRepository,
    passwords: passwordService,
    credentials,
    withTransaction: withDatabaseTransaction,
    securityEvents,
    clock,
  });
  const rateLimiter = createLoginRateLimiter({
    clock,
    limits: {
      identifier: config?.LOGIN_MAX_FAILURES_PER_EMAIL ?? DEFAULT_LOGIN_RATE_LIMITS.identifier,
      ip: config?.LOGIN_MAX_FAILURES_PER_IP ?? DEFAULT_LOGIN_RATE_LIMITS.ip,
    },
    identifierKey: (identifier) => credentials.hashSecurityIdentifier(identifier),
    ipKey: (ip) => credentials.hashSecurityIdentifier(`ip:${ip}`),
  });

  return Object.freeze({
    auth,
    employeeCredentials,
    rateLimiter,
    csrfTokens: Object.freeze({
      createCsrfToken: () => credentials.createCsrfToken(),
      verifyCsrfToken: (cookieToken, submittedToken) =>
        credentials.verifyCsrfToken(cookieToken, submittedToken),
    }),
    async recordRateLimit({ identifier, requestId, dimension }) {
      await securityEvents.record({ type: 'login.rate_limited', identifier, requestId, dimension });
    },
    async recordAdminActionDenied({ actorId, action }) {
      await securityEvents.record({
        type: 'identity.admin_action_denied',
        actorId,
        action,
      });
    },
  });
}
