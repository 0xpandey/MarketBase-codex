import { describe, expect, it, vi } from 'vitest';
import { createDemoEnquiriesService, DemoEnquiryAccessError } from './demoEnquiries.js';

const input = {
  submissionId: '59e28db7-82a9-4a7d-9920-4d60fb850352',
  name: 'Asha Mehta',
  businessEmail: 'asha@northstar.example',
  companyName: 'North Star Jewellers',
  trackingConsent: false,
};

function setup() {
  const records = new Map();
  const enquiries = {
    findBySubmissionId: vi.fn(async (id) => records.get(id) ?? null),
    create: vi.fn(async (record) => {
      const value = { _id: 'enquiry-1', createdAt: new Date(), ...record };
      records.set(record.submissionId, value);
      return value;
    }),
    appendHistory: vi.fn(),
    list: vi.fn(async () => [...records.values()]),
    count: vi.fn(async () => records.size),
    countTracked: vi.fn(async () => 0),
    findById: vi.fn(async () => null),
    findByIdInSession: vi.fn(async () => null),
    associate: vi.fn(),
  };
  const encryption = {
    encrypt: vi.fn((value) => ({ ciphertext: JSON.stringify(value) })),
    decrypt: vi.fn((value) => JSON.parse(value.ciphertext)),
  };
  const activitiesRuntime = {
    websiteEngagement: {
      hashVisitorIdentity: (value) => `hashed:${value}`,
      recordAcceptedEnquiry: vi.fn().mockResolvedValue({ accepted: true }),
    },
    associateWebsiteVisitor: vi.fn().mockResolvedValue(1),
  };
  const companiesRuntime = {
    findDemoEnquiryCandidates: vi.fn().mockResolvedValue([{ _id: 'company-1' }]),
    listAccessibleCompanyIds: vi.fn().mockResolvedValue([]),
    getAccessibleCompany: vi.fn().mockResolvedValue(null),
    detail: vi.fn().mockResolvedValue({ _id: 'company-1', archivedAt: null }),
  };
  const contactsRuntime = {
    findDemoEnquiryCandidates: vi.fn().mockResolvedValue([]),
    detail: vi.fn().mockResolvedValue({ companyId: 'company-1', archivedAt: null }),
  };
  const service = createDemoEnquiriesService({
    enquiries,
    encryption,
    activitiesRuntime,
    companiesRuntime,
    contactsRuntime,
    withTransaction: (work) => work({ id: 'session' }),
    clock: () => new Date('2026-12-09T10:00:00.000Z'),
  });
  return { service, enquiries, encryption, activitiesRuntime, companiesRuntime, records };
}

describe('demo enquiries', () => {
  it('stores a privacy-limited enquiry, preserves unverified CRM candidates, and creates no CRM record', async () => {
    const { service, enquiries, encryption, activitiesRuntime } = setup();
    await expect(service.submit({ input })).resolves.toMatchObject({ duplicate: false });
    expect(encryption.encrypt).toHaveBeenCalledWith(
      expect.objectContaining({ businessEmail: 'asha@northstar.example' }),
    );
    expect(enquiries.create).toHaveBeenCalledWith(
      expect.objectContaining({
        companyCandidateIds: ['company-1'],
        companyId: null,
        contactId: null,
        visitorKeyHash: null,
      }),
      expect.any(Object),
    );
    expect(activitiesRuntime.websiteEngagement.recordAcceptedEnquiry).not.toHaveBeenCalled();
  });

  it('keeps ambiguous company candidates unassociated until an employee verifies a match', async () => {
    const { service, enquiries, companiesRuntime } = setup();
    companiesRuntime.findDemoEnquiryCandidates.mockResolvedValue([
      { _id: 'company-1' },
      { _id: 'company-2' },
    ]);
    await service.submit({ input });

    expect(enquiries.create).toHaveBeenCalledWith(
      expect.objectContaining({
        companyCandidateIds: ['company-1', 'company-2'],
        companyId: null,
        contactId: null,
      }),
      expect.any(Object),
    );
  });

  it('records the Contact form signal only after acceptance and only with tracking opt-in', async () => {
    const { service, activitiesRuntime } = setup();
    await service.submit({
      input: {
        ...input,
        trackingConsent: true,
        visitorId: '474b4606-6bfa-47c1-bfcc-dae5a5d97f36',
        sessionId: '0c8d8362-4e0d-4a2c-aac4-a26bb68ffb73',
      },
    });
    expect(activitiesRuntime.websiteEngagement.recordAcceptedEnquiry).toHaveBeenCalledWith({
      input: expect.objectContaining({ eventId: `enquiry:${input.submissionId}` }),
      session: { id: 'session' },
    });
  });

  it('deduplicates an exact retry without storing a second enquiry', async () => {
    const { service, enquiries } = setup();
    await service.submit({ input });
    await expect(service.submit({ input })).resolves.toMatchObject({ duplicate: true });
    expect(enquiries.create).toHaveBeenCalledTimes(1);
  });

  it('does not expose enquiry review to Marketing Managers', async () => {
    const { service } = setup();
    await expect(service.list({ actor: { role: 'Marketing Manager' } })).rejects.toBeInstanceOf(
      DemoEnquiryAccessError,
    );
  });
});
