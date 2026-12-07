import { describe, expect, it, vi } from 'vitest';
import { createCompaniesService, DuplicateCompanyCandidatesError } from './companies.js';

const repId = '507f1f77bcf86cd799439011';
const admin = { userId: '507f1f77bcf86cd799439012', role: 'Admin' };

function setup(candidates = []) {
  const repository = {
    findDuplicateCandidates: vi.fn(async () => candidates),
    create: vi.fn(async (value) => value),
  };
  const employeeDirectory = { isActiveSalesRepresentative: vi.fn(async () => true) };
  return {
    service: createCompaniesService({ companies: repository, employeeDirectory }),
    repository,
    employeeDirectory,
  };
}

describe('Companies application rules', () => {
  it('checks normalized domain before name fallback and returns candidate conflict without persistence', async () => {
    const candidate = { _id: 'candidate-id', name: 'Existing', status: 'Customer' };
    const { service, repository } = setup([candidate]);
    await expect(
      service.create({
        actor: admin,
        input: {
          name: 'Other Name',
          website: 'https://www.example.com/path',
          assignedRepId: repId,
        },
      }),
    ).rejects.toMatchObject({ name: 'DuplicateCompanyCandidatesError', candidates: [candidate] });
    expect(repository.findDuplicateCandidates).toHaveBeenCalledWith({
      normalizedDomain: 'example.com',
      normalizedName: 'other name',
      scope: {},
    });
    expect(repository.create).not.toHaveBeenCalled();
    expect(new DuplicateCompanyCandidatesError([]).name).toBe('DuplicateCompanyCandidatesError');
  });

  it('uses name fallback when no domain candidate exists and creates when there are no candidates', async () => {
    const { service, repository } = setup();
    await service.create({ actor: admin, input: { name: 'Acme   Gems', assignedRepId: repId } });
    expect(repository.findDuplicateCandidates).toHaveBeenCalledWith({
      normalizedDomain: undefined,
      normalizedName: 'acme gems',
      scope: {},
    });
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        normalizedName: 'acme gems',
        status: 'Prospect',
        assignedRepId: repId,
        createdById: admin.userId,
      }),
    );
  });

  it('scopes representative duplicate checks to their own assigned companies and validates active assignment', async () => {
    const { service, repository, employeeDirectory } = setup();
    const actor = { userId: repId, role: 'Sales Representative' };
    await service.create({ actor, input: { name: 'Owned' } });
    expect(repository.findDuplicateCandidates).toHaveBeenCalledWith({
      normalizedDomain: undefined,
      normalizedName: 'owned',
      scope: { assignedRepId: repId },
    });
    expect(employeeDirectory.isActiveSalesRepresentative).toHaveBeenCalledWith(repId);
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ assignedRepId: repId, createdById: repId }),
    );
  });
});
