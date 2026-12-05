export class AuthenticationFailedError extends Error {
  constructor() {
    super('Authentication failed.');
    this.name = 'AuthenticationFailedError';
  }
}

export class SessionRefreshFailedError extends Error {
  constructor() {
    super('The session is invalid or expired.');
    this.name = 'SessionRefreshFailedError';
  }
}
