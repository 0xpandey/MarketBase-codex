import { describe, expect, it } from 'vitest';
import { createAccessTokenService } from './accessToken.service.js';
import { createMfaChallengeTokenService } from './mfaChallengeToken.service.js';

function createRepository() {
  const records = [];
  return {
    records,
    async create(record) {
      records.push(record);
    },
    async findByHash(hash) {
      return records.find((record) => record.challengeHash === hash) ?? null;
    },
  };
}

describe('restricted MFA challenge tokens', () => {
  it('issues a short-lived, purpose-scoped challenge and persists only a hash of its random ID', async () => {
    let now = Date.UTC(2026, 0, 1);
    const repository = createRepository();
    const service = createMfaChallengeTokenService({
      secret: 'mfa-challenge-test-secret-32-bytes-minimum',
      issuer: 'marketpulse-test',
      audience: 'marketpulse-web-test',
      repository,
      clock: () => now,
    });
    const result = await service.issue({
      userId: '65f000000000000000000001',
      purpose: 'adminEnrollment',
    });
    expect(result.expiresAt.getTime() - now).toBe(5 * 60 * 1000);
    expect(repository.records[0]).toMatchObject({
      userId: '65f000000000000000000001',
      purpose: 'adminEnrollment',
    });
    expect(repository.records[0].challengeHash).toMatch(/^[a-f\d]{64}$/u);
    expect(JSON.stringify(repository.records)).not.toContain(result.token);
    await expect(service.verify(result.token)).resolves.toMatchObject({
      userId: '65f000000000000000000001',
      purpose: 'adminEnrollment',
      challengeHash: repository.records[0].challengeHash,
    });

    const accessTokens = createAccessTokenService({
      secret: 'mfa-challenge-test-secret-32-bytes-minimum',
      issuer: 'marketpulse-test',
      audience: 'marketpulse-web-test',
      clock: () => new Date(now),
    });
    await expect(accessTokens.verify(result.token)).rejects.toMatchObject({
      name: 'InvalidAccessTokenError',
    });

    now += 5 * 60 * 1000;
    await expect(service.verify(result.token)).rejects.toMatchObject({ reason: 'expired' });
  });

  it('rejects malformed tokens and disallowed challenge purposes', async () => {
    const repository = createRepository();
    const service = createMfaChallengeTokenService({
      secret: 'mfa-challenge-test-secret-32-bytes-minimum',
      issuer: 'marketpulse-test',
      audience: 'marketpulse-web-test',
      repository,
    });
    await expect(service.verify('malformed')).rejects.toMatchObject({
      name: 'InvalidMfaChallengeError',
    });
    await expect(
      service.issue({ userId: '65f000000000000000000001', purpose: 'applicationAccess' }),
    ).rejects.toThrow(/purpose is invalid/u);
  });
});
