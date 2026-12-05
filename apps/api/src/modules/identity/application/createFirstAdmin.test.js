import { describe, expect, it, vi } from 'vitest';
import { AdminAlreadyExistsError } from '../domain/errors.js';
import { EmailAlreadyInUseError } from '../domain/errors.js';
import { createFirstAdminUseCase } from './createFirstAdmin.js';

function setup(overrides = {}) {
  const users = {
    hasAdmin: vi.fn().mockResolvedValue(false),
    createBootstrapAdmin: vi
      .fn()
      .mockImplementation(async (record) => ({ _id: 'admin-id', ...record })),
    ...overrides.users,
  };
  const passwords = { hash: vi.fn().mockResolvedValue('bcrypt-hash'), ...overrides.passwords };
  return { users, passwords, create: createFirstAdminUseCase({ users, passwords }) };
}

describe('first Admin provisioning', () => {
  it('creates only an Admin with normalized email and required MFA enrollment', async () => {
    const { create, users, passwords } = setup();
    const result = await create({
      email: ' Admin@Example.com ',
      password: 'A secure passphrase 2026',
    });
    expect(passwords.hash).toHaveBeenCalledWith('A secure passphrase 2026');
    expect(users.createBootstrapAdmin).toHaveBeenCalledWith({
      email: 'admin@example.com',
      normalizedEmail: 'admin@example.com',
      passwordHash: 'bcrypt-hash',
      role: 'Admin',
      status: 'active',
      mfa: { status: 'required' },
      bootstrapKey: 'first-admin',
    });
    expect(result).toEqual({
      id: 'admin-id',
      email: 'admin@example.com',
      role: 'Admin',
      status: 'active',
      mfa: { status: 'required' },
    });
    expect(result).not.toHaveProperty('passwordHash');
  });

  it('refuses when an Admin already exists and never hashes the supplied password', async () => {
    const { create, users, passwords } = setup({
      users: { hasAdmin: vi.fn().mockResolvedValue(true) },
    });
    await expect(
      create({ email: 'admin@example.com', password: 'A secure passphrase 2026' }),
    ).rejects.toBeInstanceOf(AdminAlreadyExistsError);
    expect(passwords.hash).not.toHaveBeenCalled();
    expect(users.createBootstrapAdmin).not.toHaveBeenCalled();
  });

  it('rejects invalid email before persistence', async () => {
    const { create, users, passwords } = setup();
    await expect(
      create({ email: 'not-an-email', password: 'A secure passphrase 2026' }),
    ).rejects.toThrow(/valid email/u);
    expect(passwords.hash).not.toHaveBeenCalled();
    expect(users.createBootstrapAdmin).not.toHaveBeenCalled();
  });

  it('maps duplicate-key races to a safe concurrency error', async () => {
    const { create } = setup({
      users: {
        createBootstrapAdmin: vi
          .fn()
          .mockRejectedValue({ code: 11000, message: 'private mongodb detail' }),
      },
    });
    await expect(
      create({ email: 'admin@example.com', password: 'A secure passphrase 2026' }),
    ).rejects.toThrow('An Admin account already exists or was created concurrently.');
  });

  it('maps normalized-email conflicts to a safe account conflict', async () => {
    const { create } = setup({
      users: {
        createBootstrapAdmin: vi.fn().mockRejectedValue({
          code: 11000,
          keyPattern: { normalizedEmail: 1 },
          message: 'private mongodb detail',
        }),
      },
    });
    await expect(
      create({ email: 'admin@example.com', password: 'A secure passphrase 2026' }),
    ).rejects.toBeInstanceOf(EmailAlreadyInUseError);
  });

  it('serializes concurrent bootstrap races through the unique first-admin claim', async () => {
    let inserted = false;
    const users = {
      hasAdmin: vi.fn().mockResolvedValue(false),
      createBootstrapAdmin: vi.fn(async (record) => {
        if (inserted) throw Object.assign(new Error('duplicate'), { code: 11000 });
        inserted = true;
        return { _id: 'admin-id', ...record };
      }),
    };
    const create = createFirstAdminUseCase({
      users,
      passwords: { hash: vi.fn().mockResolvedValue('hash') },
    });
    const attempts = await Promise.allSettled([
      create({ email: 'one@example.com', password: 'A secure passphrase 2026' }),
      create({ email: 'two@example.com', password: 'Another secure passphrase 2026' }),
    ]);
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(1);
  });
});
