export class IdentityAccessDeniedError extends Error {
  constructor() {
    super('This action is not permitted.');
    this.name = 'IdentityAccessDeniedError';
  }
}

export class InvitationAlreadyPendingError extends Error {
  constructor() {
    super('A valid invitation already exists for this employee.');
    this.name = 'InvitationAlreadyPendingError';
  }
}

export class EmployeeEmailUnavailableError extends Error {
  constructor() {
    super('The employee account cannot be created with this email address.');
    this.name = 'EmployeeEmailUnavailableError';
  }
}

export class InvitationInvalidError extends Error {
  constructor() {
    super('The invitation is invalid or no longer available.');
    this.name = 'InvitationInvalidError';
  }
}

export class PasswordResetUnavailableError extends Error {
  constructor() {
    super('The password reset cannot be completed.');
    this.name = 'PasswordResetUnavailableError';
  }
}

export class PasswordResetInvalidError extends Error {
  constructor() {
    super('The password reset is invalid or no longer available.');
    this.name = 'PasswordResetInvalidError';
  }
}
