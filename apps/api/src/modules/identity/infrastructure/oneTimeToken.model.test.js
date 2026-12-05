import { describe, expect, it } from 'vitest';
import { OneTimeToken } from './oneTimeToken.model.js';

describe('Identity one-time token model', () => {
  it('indexes token hashes uniquely and permits only one pending token per user and purpose', () => {
    const indexes = OneTimeToken.schema.indexes();
    expect(indexes).toContainEqual([
      { tokenHash: 1 },
      expect.objectContaining({ unique: true, name: 'identity_one_time_token_hash_unique' }),
    ]);
    expect(indexes).toContainEqual([
      { userId: 1, purpose: 1 },
      expect.objectContaining({
        unique: true,
        partialFilterExpression: { state: 'pending' },
      }),
    ]);
    expect(indexes).toContainEqual([
      { userId: 1, purpose: 1, createdAt: -1 },
      expect.objectContaining({ name: 'identity_user_token_history' }),
    ]);
    expect(indexes.some(([, options]) => options.expireAfterSeconds !== undefined)).toBe(false);
  });

  it('does not serialize the token hash', () => {
    const token = new OneTimeToken({
      tokenHash: 'sensitive-hash-value',
      purpose: 'invitation',
      userId: '65f000000000000000000001',
      createdBy: '65f000000000000000000002',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 1000),
    });
    expect(JSON.stringify(token)).not.toContain('sensitive-hash-value');
  });
});
