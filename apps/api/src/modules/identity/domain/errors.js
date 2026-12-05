export class AdminAlreadyExistsError extends Error {
  constructor() {
    super('An Admin account already exists or was created concurrently.');
    this.name = 'AdminAlreadyExistsError';
  }
}

export class EmailAlreadyInUseError extends Error {
  constructor() {
    super('That email address is already in use.');
    this.name = 'EmailAlreadyInUseError';
  }
}
