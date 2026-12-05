import { AdminAlreadyExistsError, EmailAlreadyInUseError } from '../domain/errors.js';
import { validateEmail } from '../domain/roles.js';
import { validatePassword } from '../domain/passwordPolicy.js';

export function createFirstAdminUseCase({ users, passwords }) {
  if (!users || !passwords) throw new TypeError('Identity dependencies are required.');
  return async function createFirstAdmin({ email, password }) {
    const normalizedEmail = validateEmail(email);
    validatePassword(password);

    if (await users.hasAdmin()) throw new AdminAlreadyExistsError();

    const passwordHash = await passwords.hash(password);
    try {
      const user = await users.createBootstrapAdmin({
        email: normalizedEmail,
        normalizedEmail,
        passwordHash,
        role: 'Admin',
        status: 'active',
        mfa: { status: 'required' },
        bootstrapKey: 'first-admin',
      });
      return Object.freeze({
        id: String(user._id),
        email: user.email,
        role: user.role,
        status: user.status,
        mfa: user.mfa,
      });
    } catch (error) {
      if (error?.code === 11000 && error?.keyPattern?.normalizedEmail) {
        throw new EmailAlreadyInUseError();
      }
      if (error?.code === 11000) throw new AdminAlreadyExistsError();
      throw error;
    }
  };
}
