import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../../../config/env.js';
import { createContactsRuntime } from '../index.js';
import { Contact } from './contact.model.js';
import { createLeadsRuntime } from '../../leads/index.js';
import { createCompaniesRuntime } from '../../companies/index.js';

const testUri = new URL(env.MONGODB_URI);
testUri.pathname = `/mp_contact_lead_race_${randomUUID().slice(0, 12)}`;

describe('Contact and Lead association transaction', () => {
  let leadRuntime;
  let notifyLeadQuery;
  let leadQueryGate;
  let blockLeadQuery = false;
  const companyId = new mongoose.Types.ObjectId();
  const destinationCompanyId = new mongoose.Types.ObjectId();
  const contactId = new mongoose.Types.ObjectId();
  const representativeId = new mongoose.Types.ObjectId();
  const companiesRuntime = {
    async getAccessibleCompany({ companyId: id }) {
      return { id: String(id), assignedRepId: representativeId, archivedAt: null };
    },
  };
  const employeeDirectory = { isActiveSalesRepresentative: async () => true };
  const contactsRuntime = createContactsRuntime({
    companiesRuntime,
    leadsRuntime: {
      async hasLeadForContact(id, session) {
        const exists = await leadRuntime.hasLeadForContact(id, session);
        if (blockLeadQuery) {
          blockLeadQuery = false;
          notifyLeadQuery();
          await leadQueryGate;
        }
        return exists;
      },
    },
  });
  leadRuntime = createLeadsRuntime({ companiesRuntime, contactsRuntime, employeeDirectory });

  beforeAll(async () => {
    await mongoose.connect(testUri.toString(), { serverSelectionTimeoutMS: 3000 });
    await Contact.init();
  });
  afterAll(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  it('serializes a new Lead against a Contact transfer so both cannot commit inconsistent ownership', async () => {
    await Contact.create({
      _id: contactId,
      companyId,
      name: 'Riya Mehta',
      email: 'riya@example.test',
      normalizedEmail: 'riya@example.test',
      revision: 1,
    });

    let announceQuery;
    const queryStarted = new Promise((resolve) => {
      announceQuery = resolve;
    });
    let releaseQuery;
    leadQueryGate = new Promise((resolve) => {
      releaseQuery = resolve;
    });
    notifyLeadQuery = announceQuery;
    blockLeadQuery = true;
    const transfer = contactsRuntime.transfer({
      contactId: String(contactId),
      companyId: String(destinationCompanyId),
      revision: 1,
      reason: 'Account move',
      actor: { userId: String(representativeId), role: 'Admin' },
    });
    await queryStarted;

    const leadResult = await leadRuntime.create({
      input: {
        companyId: String(companyId),
        primaryContactId: String(contactId),
        source: 'Referral',
      },
      actor: { userId: String(representativeId), role: 'Sales Representative' },
    });
    releaseQuery();

    await expect(transfer).rejects.toThrow();
    expect(leadResult.lead.companyId.toString()).toBe(companyId.toString());
    const finalContact = await Contact.findById(contactId).lean();
    expect(finalContact.companyId.toString()).toBe(companyId.toString());
  });

  it('preserves persisted Lead ownership when the Company is reassigned', async () => {
    const nextRepresentativeId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();
    const directory = { isActiveSalesRepresentative: async () => true };
    const persistedCompanies = createCompaniesRuntime({ employeeDirectory: directory });
    let persistedLeads;
    const persistedContacts = createContactsRuntime({
      companiesRuntime: persistedCompanies,
      leadsRuntime: { hasLeadForContact: (...args) => persistedLeads.hasLeadForContact(...args) },
    });
    persistedLeads = createLeadsRuntime({
      companiesRuntime: persistedCompanies,
      contactsRuntime: persistedContacts,
      employeeDirectory: directory,
    });
    const company = await persistedCompanies.create({
      input: { name: `Ownership ${randomUUID()}`, assignedRepId: String(representativeId) },
      actor: { userId: String(adminId), role: 'Admin' },
    });
    const contactResult = await persistedContacts.create({
      companyId: String(company._id),
      input: { name: 'Riya Mehta', email: `riya-${randomUUID()}@example.test` },
      actor: { userId: String(adminId), role: 'Admin' },
    });
    const leadResult = await persistedLeads.create({
      input: {
        companyId: String(company._id),
        primaryContactId: String(contactResult.contact._id),
        source: 'Referral',
      },
      actor: { userId: String(representativeId), role: 'Sales Representative' },
    });

    await persistedCompanies.reassign({
      companyId: String(company._id),
      assignedRepId: String(nextRepresentativeId),
      expectedRevision: company.revision,
      reason: 'Coverage change',
      actor: { userId: String(adminId), role: 'Admin' },
    });

    const storedLead = await persistedLeads.detail({
      leadId: String(leadResult.lead._id),
      actor: { userId: String(adminId), role: 'Admin' },
    });
    expect(String(storedLead.assignedRepId)).toBe(String(representativeId));
  });
});
