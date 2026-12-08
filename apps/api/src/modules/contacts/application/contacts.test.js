import { describe, expect, it, vi } from 'vitest';
import { createContactsService } from './contacts.js';

describe('Contacts service', () => {
  it('normalizes email for duplicate detection before creating', async () => {
    const store = { duplicates: vi.fn().mockResolvedValue([{ _id: 'existing' }]), create: vi.fn() };
    const service = createContactsService({
      contacts: store,
      companies: { getAccessibleCompany: vi.fn().mockResolvedValue({ id: 'company' }) },
      leads: {},
    });
    const result = await service.create({
      companyId: 'company',
      input: { name: 'A Person', email: ' A@Example.com ' },
      actor: { userId: 'actor', role: 'Admin' },
    });
    expect(store.duplicates).toHaveBeenCalledWith('a@example.com', undefined);
    expect(store.create).not.toHaveBeenCalled();
    expect(result.duplicates).toHaveLength(1);
  });

  it('conceals contacts whose parent company is outside a representative’s record scope', async () => {
    const contactId = 'contact-1';
    const service = createContactsService({
      contacts: { findById: vi.fn().mockResolvedValue({ _id: contactId, companyId: 'company-2' }) },
      companies: { getAccessibleCompany: vi.fn().mockResolvedValue(null) },
      leads: {},
    });
    expect(
      await service.detail({ contactId, actor: { userId: 'rep-1', role: 'Sales Representative' } }),
    ).toBeNull();
  });

  it('rejects a transfer when a lead already references the contact inside the transaction', async () => {
    const session = { id: 'transaction' };
    const transfer = vi.fn();
    const hasLeadForContact = vi.fn().mockResolvedValue(true);
    const service = createContactsService({
      contacts: {
        findById: vi
          .fn()
          .mockResolvedValue({ _id: 'contact-1', companyId: 'company-1', revision: 3 }),
        transfer,
      },
      companies: { getAccessibleCompany: vi.fn().mockResolvedValue({ archivedAt: null }) },
      leads: { hasLeadForContact },
      withTransaction: (work) => work(session),
    });
    await expect(
      service.transfer({
        contactId: 'contact-1',
        companyId: 'company-2',
        revision: 3,
        reason: 'Move',
        actor: { userId: 'admin-1', role: 'Admin' },
      }),
    ).rejects.toThrow(/lead references/i);
    expect(hasLeadForContact).toHaveBeenCalledWith('contact-1', session);
    expect(transfer).not.toHaveBeenCalled();
  });

  it('prevents creating a Contact under an archived company', async () => {
    const create = vi.fn();
    const service = createContactsService({
      contacts: { create },
      companies: { getAccessibleCompany: vi.fn().mockResolvedValue({ archivedAt: new Date() }) },
      leads: {},
    });
    expect(
      await service.create({
        companyId: 'company-1',
        input: { name: 'Riya', email: 'riya@example.com' },
        actor: { userId: 'admin-1', role: 'Admin' },
      }),
    ).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects archived destination companies before transfer', async () => {
    const transfer = vi.fn();
    let companyRead = 0;
    const service = createContactsService({
      contacts: {
        findById: vi
          .fn()
          .mockResolvedValue({ _id: 'contact-1', companyId: 'company-1', revision: 1 }),
        transfer,
      },
      companies: {
        getAccessibleCompany: vi
          .fn()
          .mockImplementation(async () =>
            ++companyRead === 1 ? { archivedAt: null } : { archivedAt: new Date() },
          ),
      },
      leads: { hasLeadForContact: vi.fn() },
    });
    expect(
      await service.transfer({
        contactId: 'contact-1',
        companyId: 'company-2',
        revision: 1,
        reason: 'Move',
        actor: { userId: 'admin-1', role: 'Admin' },
      }),
    ).toBeNull();
    expect(transfer).not.toHaveBeenCalled();
  });

  it('surfaces a Contact revision conflict instead of overwriting concurrent edits', async () => {
    const service = createContactsService({
      contacts: {
        findById: vi.fn().mockResolvedValue({
          _id: 'contact-1',
          companyId: 'company-1',
          revision: 2,
          archivedAt: null,
        }),
        update: vi.fn().mockResolvedValue(null),
      },
      companies: { getAccessibleCompany: vi.fn().mockResolvedValue({ archivedAt: null }) },
      leads: {},
    });
    await expect(
      service.update({
        contactId: 'contact-1',
        input: { expectedRevision: 1, name: 'New name' },
        actor: { userId: 'admin-1', role: 'Admin' },
      }),
    ).rejects.toThrow(/changed/i);
  });
});
