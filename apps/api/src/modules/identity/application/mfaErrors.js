export class MfaChallengeFailedError extends Error {
  constructor() {
    super('Authentication failed.');
    this.name = 'MfaChallengeFailedError';
  }
}

export class MfaVerificationFailedError extends Error {
  constructor() {
    super('Authentication failed.');
    this.name = 'MfaVerificationFailedError';
  }
}

export class MfaOperationDeniedError extends Error {
  constructor() {
    super('This MFA operation is not permitted.');
    this.name = 'MfaOperationDeniedError';
  }
}

export class MfaRateLimitExceededError extends Error {
  constructor(retryAfter) {
    super('Too many verification attempts. Try again later.');
    this.name = 'MfaRateLimitExceededError';
    this.retryAfter = retryAfter;
  }
}
