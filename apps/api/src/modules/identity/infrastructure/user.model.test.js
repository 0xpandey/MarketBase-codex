import { describe, expect, it } from 'vitest';
import { User } from './user.model.js';

function validUser(overrides = {}) {
  return new User({
    email: 'Admin@Example.com',
    passwordHash: '$2b$10$hashplaceholder',
    role: 'Admin',
    status: 'active',
    mfa: { status: 'required' },
    ...overrides,
  });
}

describe('Identity User model', () => {
  it('accepts each approved role and normalizes account email', async () => {
    for (const role of ['Admin', 'Sales Manager', 'Sales Representative', 'Marketing Manager']) {
      const user = validUser({ role });
      await expect(user.validate()).resolves.toBeUndefined();
      expect(user.email).toBe('admin@example.com');
      expect(user.normalizedEmail).toBe('admin@example.com');
    }
  });

  it('rejects arbitrary roles, invalid status, and Admin MFA bypass', async () => {
    await expect(validUser({ role: 'Owner' }).validate()).rejects.toMatchObject({
      name: 'ValidationError',
    });
    await expect(validUser({ status: 'deleted' }).validate()).rejects.toMatchObject({
      name: 'ValidationError',
    });
    await expect(validUser({ mfa: { status: 'notEnabled' } }).validate()).rejects.toMatchObject({
      name: 'ValidationError',
    });
  });

  it('requires email, password hash, role, status, and MFA state', async () => {
    await expect(new User().validate()).rejects.toMatchObject({ name: 'ValidationError' });
  });

  it('defines unique normalized-email and first-bootstrap indexes', () => {
    const indexes = User.schema.indexes();
    expect(indexes).toContainEqual([
      { normalizedEmail: 1 },
      expect.objectContaining({ unique: true, name: 'user_email_unique' }),
    ]);
    expect(indexes).toContainEqual([
      { bootstrapKey: 1 },
      expect.objectContaining({
        unique: true,
        partialFilterExpression: { bootstrapKey: 'first-admin' },
      }),
    ]);
  });

  it('never serializes password hashes or bootstrap metadata', async () => {
    const user = validUser({ normalizedEmail: 'admin@example.com', bootstrapKey: 'first-admin' });
    await user.validate();
    const serialized = JSON.stringify(user);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('$2b$');
    expect(serialized).not.toContain('bootstrapKey');
    expect(user.toJSON()).toMatchObject({ email: 'admin@example.com', role: 'Admin' });
  });

  it('never serializes encrypted or pending MFA secrets, recovery hashes, or replay metadata', async () => {
    const user = validUser({
      mfa: {
        status: 'enrolled',
        secret: {
          ciphertext: 'encrypted-secret',
          nonce: 'nonce-value',
          authTag: 'tag-value',
          keyId: 'mfa-key-1',
        },
        pendingSecret: { ciphertext: 'pending-secret', nonce: 'n', authTag: 't', keyId: 'id' },
        verifiedAt: new Date(),
        lastTotpTimeStep: 123,
        recoveryCodeHashes: ['recovery-hash-value'],
      },
    });
    await user.validate();
    const serialized = JSON.stringify(user);
    for (const value of [
      'encrypted-secret',
      'pending-secret',
      'recovery-hash-value',
      'lastTotpTimeStep',
      'verifiedAt',
    ]) {
      expect(serialized).not.toContain(value);
    }
    expect(user.toJSON().mfa.status).toBe('enrolled');
  });
});
