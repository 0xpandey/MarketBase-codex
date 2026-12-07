import { describe, expect, it } from 'vitest';
import { Company } from './company.model.js';

describe('Company model', () => {
  it('requires normalized name, assigned representative and creator, and defaults status', async () => {
    const company = new Company({
      name: 'Acme',
      normalizedName: 'acme',
      assignedRepId: '507f1f77bcf86cd799439011',
      createdById: '507f1f77bcf86cd799439012',
    });
    await expect(company.validate()).resolves.toBeUndefined();
    expect(company.status).toBe('Prospect');
    await expect(new Company().validate()).rejects.toMatchObject({ name: 'ValidationError' });
  });
  it('rejects unsupported status/size and does not define unique company keys', async () => {
    const company = new Company({
      name: 'Acme',
      normalizedName: 'acme',
      assignedRepId: '507f1f77bcf86cd799439011',
      createdById: '507f1f77bcf86cd799439012',
      status: 'Archived',
      size: 'Huge',
    });
    await expect(company.validate()).rejects.toMatchObject({ name: 'ValidationError' });
    expect(Company.schema.indexes().every(([, options]) => !options.unique)).toBe(true);
    expect(Company.schema.indexes().map(([keys]) => Object.keys(keys)[0])).toEqual(
      expect.arrayContaining([
        'normalizedName',
        'normalizedDomain',
        'status',
        'size',
        'industry',
        'location.country',
        'assignedRepId',
      ]),
    );
  });
});
