import { describe, expect, it, vi } from 'vitest';
import { createLeadsService } from './leads.js';
import { createCompaniesService } from '../../companies/index.js';

describe('Leads service', () => {
  it('inherits the current company representative and marks duplicate pairs for review', async () => {
    const companyId = '507f1f77bcf86cd799439011';
    const contactId = '507f1f77bcf86cd799439012';
    const repId = '507f1f77bcf86cd799439013';
    const session = { id: 'lead-create-tx' };
    const associationStore = {
      detail: vi
        .fn()
        .mockResolvedValue({ _id: contactId, companyId, revision: 4, archivedAt: null }),
      registerLeadAssociation: vi.fn().mockResolvedValue({ revision: 5 }),
    };
    const leadStore = {
      duplicates: vi.fn().mockResolvedValue([{ _id: 'prior' }]),
      create: vi.fn((value) => value),
    };
    const service = createLeadsService({
      leads: leadStore,
      companies: {
        getAccessibleCompany: vi
          .fn()
          .mockResolvedValue({ id: companyId, assignedRepId: repId, archivedAt: null }),
      },
      contacts: associationStore,
      employeeDirectory: { isActiveSalesRepresentative: vi.fn().mockResolvedValue(true) },
      withTransaction: (work) => work(session),
    });
    const result = await service.create({
      input: { companyId, primaryContactId: contactId, source: 'Referral' },
      actor: { userId: repId, role: 'Sales Representative' },
    });
    expect(leadStore.create).toHaveBeenCalledWith(
      expect.objectContaining({ assignedRepId: repId, stage: 'New', duplicateReview: true }),
      session,
    );
    expect(result.duplicates).toHaveLength(1);
    expect(associationStore.registerLeadAssociation).toHaveBeenCalledWith({
      contactId,
      companyId,
      expectedRevision: 4,
      session,
    });
  });

  it('denies Marketing Manager lead reads and conceals another representative’s lead', async () => {
    const lead = { _id: 'lead-1', assignedRepId: 'rep-2' };
    const leads = { find: vi.fn().mockResolvedValue(lead), list: vi.fn(), history: vi.fn() };
    const service = createLeadsService({
      leads,
      companies: {},
      contacts: {},
      employeeDirectory: {},
    });
    expect(
      await service.detail({
        leadId: lead._id,
        actor: { userId: 'rep-1', role: 'Sales Representative' },
      }),
    ).toBeNull();
    expect(
      await service.detail({
        leadId: lead._id,
        actor: { userId: 'marketing-1', role: 'Marketing Manager' },
      }),
    ).toBeNull();
    await expect(
      service.list({ query: {}, actor: { userId: 'marketing-1', role: 'Marketing Manager' } }),
    ).rejects.toThrow(/not permitted/i);
    expect(leads.list).not.toHaveBeenCalled();
  });

  it('applies assigned-lead scope before list rows and totals', async () => {
    const leads = { list: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) };
    const service = createLeadsService({
      leads,
      companies: {},
      contacts: {},
      employeeDirectory: {},
    });
    await service.list({
      query: { page: 1, limit: 20, sortBy: 'updatedAt', sortOrder: 'desc' },
      actor: { userId: 'rep-1', role: 'Sales Representative' },
    });
    expect(leads.list.mock.calls[0][0]).toEqual({ assignedRepId: 'rep-1' });
    expect(leads.count.mock.calls[0][0]).toEqual({ assignedRepId: 'rep-1' });
  });

  it('allows only sales managers to filter the pipeline by representative', async () => {
    const leads = { list: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) };
    const service = createLeadsService({
      leads,
      companies: {},
      contacts: {},
      employeeDirectory: {},
    });
    await service.list({
      query: { page: 1, limit: 20, assignedRepId: 'rep-2', sortBy: 'updatedAt', sortOrder: 'desc' },
      actor: { userId: 'manager-1', role: 'Sales Manager' },
    });
    expect(leads.count).toHaveBeenCalledWith({ assignedRepId: 'rep-2' }, null);
    await expect(
      service.list({
        query: {
          page: 1,
          limit: 20,
          assignedRepId: 'rep-2',
          sortBy: 'updatedAt',
          sortOrder: 'desc',
        },
        actor: { userId: 'rep-1', role: 'Sales Representative' },
      }),
    ).rejects.toThrow(/not permitted/i);
  });

  it.each(['Converted', 'Lost'])(
    'keeps %s leads terminal and rejects edits/transitions',
    async (stage) => {
      const lead = { _id: 'lead-1', assignedRepId: 'rep-1', stage, revision: 2 };
      const leads = {
        find: vi.fn().mockResolvedValue(lead),
        update: vi.fn(),
        transition: vi.fn(),
        history: vi.fn(),
      };
      const service = createLeadsService({
        leads,
        companies: {},
        contacts: {},
        employeeDirectory: {},
      });
      await expect(
        service.update({
          leadId: lead._id,
          input: { expectedRevision: 2, source: 'Updated' },
          actor: { userId: 'rep-1', role: 'Sales Representative' },
        }),
      ).rejects.toThrow(/terminal/i);
      await expect(
        service.transition({
          leadId: lead._id,
          expectedRevision: 2,
          stage: 'Qualified',
          reason: 'Correction',
          actor: { userId: 'rep-1', role: 'Sales Representative' },
        }),
      ).rejects.toThrow(/terminal/i);
      expect(leads.update).not.toHaveBeenCalled();
      expect(leads.transition).not.toHaveBeenCalled();
    },
  );

  it('rejects archived company/contact associations before creating a lead', async () => {
    const create = vi.fn();
    const service = createLeadsService({
      leads: { create },
      companies: { getAccessibleCompany: vi.fn().mockResolvedValue({ archivedAt: new Date() }) },
      contacts: {
        detail: vi
          .fn()
          .mockResolvedValue({ companyId: 'company-1', revision: 1, archivedAt: null }),
      },
      employeeDirectory: {},
    });
    const result = await service.create({
      input: { companyId: 'company-1', primaryContactId: 'contact-1', source: 'Web' },
      actor: { userId: 'rep-1', role: 'Sales Representative' },
    });
    expect(result).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it('does not create a Lead when a concurrent Contact transfer wins its revision check', async () => {
    const create = vi.fn();
    const service = createLeadsService({
      leads: { create, duplicates: vi.fn() },
      companies: {
        getAccessibleCompany: vi
          .fn()
          .mockResolvedValue({ assignedRepId: 'rep-1', archivedAt: null }),
      },
      contacts: {
        detail: vi
          .fn()
          .mockResolvedValue({ companyId: 'company-1', revision: 3, archivedAt: null }),
        registerLeadAssociation: vi.fn().mockResolvedValue(null),
      },
      employeeDirectory: { isActiveSalesRepresentative: vi.fn().mockResolvedValue(true) },
      withTransaction: (work) => work({ id: 'race-tx' }),
    });
    await expect(
      service.create({
        input: { companyId: 'company-1', primaryContactId: 'contact-1', source: 'Referral' },
        actor: { userId: 'rep-1', role: 'Sales Representative' },
      }),
    ).rejects.toThrow(/changed/i);
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps reassignment history append-only and reports stale revisions without appending history', async () => {
    const session = { id: 'tx-1' };
    const lead = { _id: 'lead-1', assignedRepId: 'rep-1', stage: 'New', revision: 2 };
    const reassign = vi.fn().mockResolvedValue(null);
    const appendHistory = vi.fn();
    const service = createLeadsService({
      leads: { find: vi.fn().mockResolvedValue(lead), reassign, appendHistory },
      companies: {},
      contacts: {},
      employeeDirectory: { isActiveSalesRepresentative: vi.fn().mockResolvedValue(true) },
      withTransaction: (work) => work(session),
    });
    await expect(
      service.reassign({
        leadId: lead._id,
        assignedRepId: 'rep-2',
        expectedRevision: 1,
        reason: 'Coverage',
        actor: { userId: 'manager-1', role: 'Sales Manager' },
      }),
    ).rejects.toThrow(/changed/i);
    expect(reassign).toHaveBeenCalledWith('lead-1', 1, 'rep-2', session);
    expect(appendHistory).not.toHaveBeenCalled();
  });

  it('appends ownership history atomically on authorized reassignment', async () => {
    const session = { id: 'tx-ownership' };
    const lead = { _id: 'lead-1', assignedRepId: 'rep-1', stage: 'New', revision: 4 };
    const updated = { ...lead, assignedRepId: 'rep-2', revision: 5 };
    const appendHistory = vi.fn();
    const service = createLeadsService({
      leads: {
        find: vi.fn().mockResolvedValue(lead),
        reassign: vi.fn().mockResolvedValue(updated),
        appendHistory,
      },
      companies: {},
      contacts: {},
      employeeDirectory: { isActiveSalesRepresentative: vi.fn().mockResolvedValue(true) },
      withTransaction: (work) => work(session),
    });
    await expect(
      service.reassign({
        leadId: lead._id,
        assignedRepId: 'rep-2',
        expectedRevision: 4,
        reason: 'Territory change',
        actor: { userId: 'manager-1', role: 'Sales Manager' },
      }),
    ).resolves.toEqual(updated);
    expect(appendHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'REASSIGNED',
        previousValue: 'rep-1',
        newValue: 'rep-2',
        reason: 'Territory change',
      }),
      session,
    );
  });

  it('preserves existing Lead ownership when the owning Company is reassigned', async () => {
    const companyId = '507f1f77bcf86cd799439011';
    const priorRepId = '507f1f77bcf86cd799439012';
    const nextRepId = '507f1f77bcf86cd799439013';
    const existingLead = { companyId, assignedRepId: priorRepId };
    const companyRecord = {
      _id: companyId,
      assignedRepId: priorRepId,
      revision: 1,
      archivedAt: null,
    };
    const service = createCompaniesService({
      companies: {
        findByIdInSession: vi.fn().mockResolvedValue(companyRecord),
        assign: vi.fn().mockImplementation(async () => ({
          ...companyRecord,
          assignedRepId: nextRepId,
          revision: 2,
        })),
      },
      ownershipEvents: { append: vi.fn() },
      lifecycleEvents: {},
      employeeDirectory: { isActiveSalesRepresentative: vi.fn().mockResolvedValue(true) },
      withTransaction: (work) => work({ id: 'company-tx' }),
    });
    await service.reassign({
      companyId,
      assignedRepId: nextRepId,
      expectedRevision: 1,
      reason: 'Territory change',
      actor: { userId: 'manager-1', role: 'Sales Manager' },
    });
    expect(existingLead.assignedRepId).toBe(priorRepId);
  });
});
