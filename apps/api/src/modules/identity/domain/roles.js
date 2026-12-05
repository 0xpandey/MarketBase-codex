export const USER_ROLES = Object.freeze([
  'Admin',
  'Sales Manager',
  'Sales Representative',
  'Marketing Manager',
]);

export const ACCOUNT_STATUSES = Object.freeze(['pendingActivation', 'active', 'deactivated']);

export const MFA_STATUSES = Object.freeze(['notEnabled', 'required', 'enrolled']);

export function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function validateEmail(email) {
  const normalizedEmail = normalizeEmail(email);
  if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalizedEmail)) {
    throw new TypeError('Enter a valid email address.');
  }
  return normalizedEmail;
}
