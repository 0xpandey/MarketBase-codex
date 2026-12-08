import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../../config/env.js';
import { createCompaniesRuntime } from '../index.js';
import { Company } from './company.model.js';
import { CompanyOwnershipEvent } from './companyOwnershipEvent.model.js';
import { CompanyLifecycleEvent } from './companyLifecycleEvent.model.js';
import { User } from '../../identity/infrastructure/user.model.js';
import { userRepository } from '../../identity/infrastructure/user.repository.js';
import { createEmployeeDirectory } from '../../identity/application/employeeDirectory.js';
import { createCompaniesRouter } from '../../../transport/routes/companies.routes.js';
import { createOwnershipHistoryBackfill } from '../application/ownershipHistoryBackfill.js';
import { createCompaniesService } from '../application/companies.js';
import { companyRepository } from './company.repository.js';
import {
  companyOwnershipEventRepository,
  createCompanyOwnershipEventRepository,
} from './companyOwnershipEvent.repository.js';
import { companyLifecycleEventRepository } from './companyLifecycleEvent.repository.js';
import { withDatabaseTransaction } from '../../../infrastructure/database/transactions.js';

const testUri = new URL(env.MONGODB_URI);
testUri.pathname = `/mp_companies_${randomUUID().slice(0, 12)}`;
const people = Object.fromEntries(
  [
    'Admin',
    'Sales Manager',
    'Sales Representative',
    'Marketing Manager',
    'Other Representative',
    'Second Representative',
  ].map((name) => [name, new mongoose.Types.ObjectId()]),
);
const authRuntime = {
  auth: {
    async authenticateAccessToken(token) {
      const [encodedRole, userId] = token.split('|');
      const role = Buffer.from(encodedRole, 'base64url').toString();
      return { role, userId };
    },
  },
  employeeDirectory: createEmployeeDirectory({ users: userRepository }),
};
const companiesRuntime = createCompaniesRuntime({
  employeeDirectory: authRuntime.employeeDirectory,
});
const app = express();
app.use(express.json());
app.use('/api/v1/companies', createCompaniesRouter({ authRuntime, companiesRuntime }));

function as(role, id = people[role]) {
  return `Bearer ${Buffer.from(role).toString('base64url')}|${id}`;
}

function createReadBarrier(participants) {
  let arrived = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  return async () => {
    if (arrived >= participants) return;
    arrived++;
    if (arrived === participants) release();
    await gate;
  };
}

function createCompaniesAppWithRepository(companies) {
  const runtime = createCompaniesService({
    companies,
    ownershipEvents: companyOwnershipEventRepository,
    lifecycleEvents: companyLifecycleEventRepository,
    employeeDirectory: authRuntime.employeeDirectory,
    withTransaction: withDatabaseTransaction,
  });
  const testApp = express();
  testApp.use(express.json());
  testApp.use(
    '/api/v1/companies',
    createCompaniesRouter({ authRuntime, companiesRuntime: runtime }),
  );
  return testApp;
}

async function addUser(name, role, status = 'active') {
  return User.create({
    _id: people[name],
    email: `${name.toLowerCase().replaceAll(' ', '.')}@example.test`,
    passwordHash: 'hash',
    role,
    status,
    mfa: { status: role === 'Admin' ? 'required' : 'notEnabled' },
  });
}
async function createCompany(name, repId = people['Sales Representative'], overrides = {}) {
  return Company.create({
    name,
    normalizedName: name.toLowerCase(),
    assignedRepId: repId,
    createdById: people.Admin,
    revision: 1,
    ...overrides,
  });
}

describe('Companies API MongoDB integration', () => {
  let connected = false;
  beforeAll(async () => {
    await mongoose.connect(testUri.toString(), { serverSelectionTimeoutMS: 3000 });
    connected = true;
    await Promise.all([
      Company.init(),
      CompanyOwnershipEvent.init(),
      CompanyLifecycleEvent.init(),
      User.init(),
    ]);
  });
  beforeEach(async () => {
    await Company.deleteMany({});
    await CompanyOwnershipEvent.deleteMany({});
    await CompanyLifecycleEvent.deleteMany({});
    await User.deleteMany({});
    for (const role of [
      'Admin',
      'Sales Manager',
      'Sales Representative',
      'Marketing Manager',
      'Other Representative',
      'Second Representative',
    ]) {
      await addUser(
        role,
        role.includes('Representative') ? 'Sales Representative' : role,
        role === 'Other Representative' ? 'deactivated' : 'active',
      );
    }
  });
  afterEach(async () => {
    await Promise.all([
      Company.deleteMany({}),
      CompanyOwnershipEvent.deleteMany({}),
      CompanyLifecycleEvent.deleteMany({}),
      User.deleteMany({}),
    ]);
  });
  afterAll(async () => {
    if (connected) {
      try {
        await mongoose.connection.dropDatabase();
      } finally {
        await mongoose.disconnect();
      }
    }
  });

  it('allows Admin/Manager creation, defaults fields, and rejects inactive or forged assignment identities', async () => {
    const admin = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .send({
        name: 'Gold House',
        assignedRepId: String(people['Sales Representative']),
        createdById: String(people['Other Representative']),
      });
    expect(admin.status).toBe(400);
    const created = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .send({ name: 'Gold House', assignedRepId: String(people['Sales Representative']) });
    expect(created.status).toBe(201);
    expect(created.body.data.company.status).toBe('Prospect');
    const manager = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Sales Manager'))
      .send({ name: 'Gem Works', assignedRepId: String(people['Sales Representative']) });
    expect(manager.status).toBe(201);
    const inactive = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .send({ name: 'Inactive Rep Co', assignedRepId: String(people['Other Representative']) });
    expect(inactive.status).toBe(400);
  });
  it('forces representative self assignment, blocks Marketing creation, and detects duplicates without creating', async () => {
    const owned = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Sales Representative'))
      .send({ name: 'Mine' });
    expect(owned.status).toBe(201);
    expect(owned.body.data.company.assignedRepId).toBe(String(people['Sales Representative']));
    const forbidden = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Sales Representative'))
      .send({ name: 'Nope', assignedRepId: String(people['Other Representative']) });
    expect(forbidden.status).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/companies')
          .set('Authorization', as('Marketing Manager'))
          .send({ name: 'Nope' })
      ).status,
    ).toBe(403);
    await createCompany('Example', people.Admin, {
      normalizedName: 'example',
      normalizedDomain: 'example.com',
    });
    const duplicate = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .send({
        name: 'Another',
        website: 'https://www.example.com',
        assignedRepId: String(people['Sales Representative']),
      });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('DUPLICATE_COMPANY_CANDIDATES');
    expect(duplicate.body.data.candidates[0]).not.toHaveProperty('assignedRepId');
    expect(await Company.countDocuments()).toBe(2);

    await createCompany('Name Candidate', people.Admin, { normalizedName: 'name candidate' });
    await createCompany('Domain Candidate', people.Admin, {
      normalizedName: 'domain candidate',
      normalizedDomain: 'domain-match.test',
    });
    const precedence = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .send({
        name: 'Name Candidate',
        website: 'domain-match.test',
        assignedRepId: String(people['Sales Representative']),
      });
    expect(precedence.status).toBe(409);
    expect(precedence.body.data.candidates.map((candidate) => candidate.name)).toEqual([
      'Domain Candidate',
    ]);
    const nameFallback = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .send({ name: 'Name Candidate', assignedRepId: String(people['Sales Representative']) });
    expect(nameFallback.status).toBe(409);
    expect(nameFallback.body.data.candidates.map((candidate) => candidate.name)).toEqual([
      'Name Candidate',
    ]);
    expect(await Company.countDocuments()).toBe(4);
  });

  it('paginates with correct offset, limits, totals, empty metadata, and rejects invalid inputs', async () => {
    const rows = [
      ['Oldest', '2024-01-01T00:00:00.000Z'],
      ['Older', '2024-01-02T00:00:00.000Z'],
      ['Newer', '2024-01-03T00:00:00.000Z'],
      ['Newest', '2024-01-04T00:00:00.000Z'],
    ];
    for (const [index, [name, createdAt]] of rows.entries()) {
      await createCompany(name, people['Sales Representative'], {
        _id: new mongoose.Types.ObjectId(`00000000000000000000000${index + 1}`),
        normalizedName: name.toLowerCase(),
        createdAt: new Date(createdAt),
      });
    }

    const first = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .query({ limit: 2 });
    expect(first.body.data.companies.map((company) => company.name)).toEqual(['Newest', 'Newer']);
    expect(first.body.meta.pagination).toEqual({ page: 1, limit: 2, total: 4, totalPages: 2 });

    const second = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .query({ page: 2, limit: 2 });
    expect(second.body.data.companies.map((company) => company.name)).toEqual(['Older', 'Oldest']);
    expect(second.body.meta.pagination).toEqual({ page: 2, limit: 2, total: 4, totalPages: 2 });

    const empty = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .query({ industry: 'No such industry' });
    expect(empty.body.data.companies).toEqual([]);
    expect(empty.body.meta.pagination).toEqual({ page: 1, limit: 20, total: 0, totalPages: 0 });

    const maximum = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .query({ limit: 100 });
    expect(maximum.status).toBe(200);
    expect(maximum.body.meta.pagination).toEqual({ page: 1, limit: 100, total: 4, totalPages: 1 });

    for (const query of [
      { page: 0 },
      { page: 1.5 },
      { page: 1_000_001 },
      { limit: 0 },
      { limit: -1 },
      { limit: 1.5 },
      { limit: 101 },
    ]) {
      const response = await request(app)
        .get('/api/v1/companies')
        .set('Authorization', as('Admin'))
        .query(query);
      expect(response.status, JSON.stringify(query)).toBe(400);
      expect(response.body.error.code).toBe('INVALID_REQUEST');
    }
  });

  it('searches normalized names and domains and combines search with filters', async () => {
    await createCompany('Café Gold House', people['Sales Representative'], {
      normalizedName: 'café gold house',
      normalizedDomain: 'xn--bcher-kva.de',
      industry: 'Jewellery',
    });
    await createCompany('Café Silver House', people['Second Representative'], {
      normalizedName: 'café silver house',
      normalizedDomain: 'silver.example',
      industry: 'Retail',
    });

    const byName = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .query({ search: 'CAFÉ   GOLD' });
    expect(byName.body.data.companies.map((company) => company.name)).toEqual(['Café Gold House']);

    const byDomain = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .query({ search: 'XN--BCHER-KVA' });
    expect(byDomain.body.data.companies.map((company) => company.name)).toEqual([
      'Café Gold House',
    ]);

    const combined = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .query({ search: 'café', industry: 'Retail' });
    expect(combined.body.data.companies.map((company) => company.name)).toEqual([
      'Café Silver House',
    ]);
    expect(combined.body.meta.pagination.total).toBe(1);
  });

  it('applies each list filter and restricts assignedRepId filtering by role', async () => {
    await createCompany('Prospect Small', people['Sales Representative'], {
      status: 'Prospect',
      size: 'Small',
      industry: 'Jewellery',
      location: { country: 'India' },
    });
    await createCompany('Customer Medium', people['Second Representative'], {
      status: 'Customer',
      size: 'Medium',
      industry: 'Retail',
      location: { country: 'United States' },
    });
    await createCompany('Inactive Large', people['Sales Representative'], {
      status: 'Inactive',
      size: 'Large',
      industry: 'Technology',
      location: { country: 'Canada' },
    });

    const cases = [
      [{ status: 'Customer' }, 'Customer Medium'],
      [{ size: 'Large' }, 'Inactive Large'],
      [{ industry: 'Jewellery' }, 'Prospect Small'],
      [{ country: 'United States' }, 'Customer Medium'],
      [{ assignedRepId: String(people['Second Representative']) }, 'Customer Medium'],
    ];
    for (const [query, expectedName] of cases) {
      const response = await request(app)
        .get('/api/v1/companies')
        .set('Authorization', as('Admin'))
        .query(query);
      expect(
        response.body.data.companies.map((company) => company.name),
        JSON.stringify(query),
      ).toEqual([expectedName]);
    }

    for (const role of ['Sales Representative', 'Marketing Manager']) {
      const response = await request(app)
        .get('/api/v1/companies')
        .set('Authorization', as(role))
        .query({ assignedRepId: String(people['Second Representative']) });
      expect(response.status, role).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('sorts by every allowlisted field in both directions and defaults to createdAt descending', async () => {
    const records = [
      {
        id: '000000000000000000000101',
        name: 'Gamma',
        status: 'Customer',
        size: 'Large',
        industry: 'Zulu',
        date: '2024-01-03',
      },
      {
        id: '000000000000000000000102',
        name: 'Alpha',
        status: 'Prospect',
        size: 'Small',
        industry: 'Alpha',
        date: '2024-01-01',
      },
      {
        id: '000000000000000000000103',
        name: 'Beta',
        status: 'Inactive',
        size: 'Medium',
        industry: 'Beta',
        date: '2024-01-02',
      },
    ];
    for (const record of records) {
      await createCompany(record.name, people['Sales Representative'], {
        _id: new mongoose.Types.ObjectId(record.id),
        normalizedName: record.name.toLowerCase(),
        status: record.status,
        size: record.size,
        industry: record.industry,
        createdAt: new Date(`${record.date}T00:00:00.000Z`),
      });
    }

    const expected = {
      name: ['Alpha', 'Beta', 'Gamma'],
      createdAt: ['Alpha', 'Beta', 'Gamma'],
      status: ['Gamma', 'Beta', 'Alpha'],
      size: ['Gamma', 'Beta', 'Alpha'],
      industry: ['Alpha', 'Beta', 'Gamma'],
    };
    for (const [sortBy, ascending] of Object.entries(expected)) {
      const asc = await request(app)
        .get('/api/v1/companies')
        .set('Authorization', as('Admin'))
        .query({ sortBy, sortOrder: 'asc' });
      expect(
        asc.body.data.companies.map((company) => company.name),
        `${sortBy} asc`,
      ).toEqual(ascending);

      const desc = await request(app)
        .get('/api/v1/companies')
        .set('Authorization', as('Admin'))
        .query({ sortBy, sortOrder: 'desc' });
      expect(
        desc.body.data.companies.map((company) => company.name),
        `${sortBy} desc`,
      ).toEqual([...ascending].reverse());
    }

    const defaultSort = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Admin'));
    expect(defaultSort.body.data.companies.map((company) => company.name)).toEqual([
      'Gamma',
      'Beta',
      'Alpha',
    ]);
  });

  it('uses _id as an explicit deterministic tie-breaker in both sort directions', async () => {
    const ids = [
      new mongoose.Types.ObjectId('000000000000000000000201'),
      new mongoose.Types.ObjectId('000000000000000000000202'),
      new mongoose.Types.ObjectId('000000000000000000000203'),
    ];
    for (const [index, id] of ids.entries()) {
      await createCompany(`Tie ${index}`, people['Sales Representative'], {
        _id: id,
        normalizedName: `tie ${index}`,
        status: 'Customer',
      });
    }
    for (const [sortOrder, expectedIds] of [
      ['asc', ids],
      ['desc', [...ids].reverse()],
    ]) {
      const response = await request(app)
        .get('/api/v1/companies')
        .set('Authorization', as('Admin'))
        .query({ sortBy: 'status', sortOrder });
      expect(response.body.data.companies.map((company) => company._id)).toEqual(
        expectedIds.map(String),
      );
    }
  });

  it('allows Sales Managers across representatives and scopes representative totals and detail reads', async () => {
    const own = await createCompany('Own Company', people['Sales Representative']);
    const other = await createCompany('Other Company', people['Second Representative']);

    const managerList = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Sales Manager'));
    expect(managerList.body.data.companies.map((company) => company.name)).toHaveLength(2);
    expect(managerList.body.meta.pagination.total).toBe(2);
    expect(
      (
        await request(app)
          .get(`/api/v1/companies/${other.id}`)
          .set('Authorization', as('Sales Manager'))
      ).status,
    ).toBe(200);

    const representativeList = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Sales Representative'))
      .query({ limit: 1 });
    expect(representativeList.body.data.companies.map((company) => company.name)).toEqual([
      'Own Company',
    ]);
    expect(representativeList.body.meta.pagination).toMatchObject({
      page: 1,
      limit: 1,
      total: 1,
      totalPages: 1,
    });
    const hiddenDetail = await request(app)
      .get(`/api/v1/companies/${other.id}`)
      .set('Authorization', as('Sales Representative'));
    expect(hiddenDetail.status).toBe(404);
    expect(hiddenDetail.body.error).toEqual({
      code: 'NOT_FOUND',
      message: 'Company not found.',
    });
    expect(own.assignedRepId.toString()).toBe(String(people['Sales Representative']));
  });

  it('archives and reactivates with revisioned lifecycle history and consistent visibility', async () => {
    const company = await createCompany('Lifecycle Company', people['Sales Representative'], {
      normalizedName: 'lifecycle company',
    });
    const archived = await request(app)
      .post(`/api/v1/companies/${company.id}/archive`)
      .set('Authorization', as('Sales Manager'))
      .send({ expectedRevision: 1 });
    expect(archived.status).toBe(200);
    expect(archived.body.data.company).toMatchObject({ revision: 2 });
    expect(archived.body.data.company.archivedAt).toBeTruthy();
    expect(archived.body.data.company).not.toHaveProperty('archivedById');
    const persistedArchived = await Company.findById(company._id).lean();
    expect(String(persistedArchived.archivedById)).toBe(String(people['Sales Manager']));
    expect(persistedArchived.revision).toBe(2);

    expect(
      (await request(app).get('/api/v1/companies').set('Authorization', as('Admin'))).body.data
        .companies,
    ).toEqual([]);
    const archivedList = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .query({ archiveStatus: 'archived' });
    expect(archivedList.body.data.companies.map(({ _id }) => _id)).toEqual([String(company._id)]);
    const allList = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Sales Manager'))
      .query({ archiveStatus: 'all' });
    expect(allList.body.data.companies).toHaveLength(1);
    expect(
      (
        await request(app)
          .get(`/api/v1/companies/${company.id}`)
          .set('Authorization', as('Sales Representative'))
      ).status,
    ).toBe(200);

    const firstEvent = await CompanyLifecycleEvent.findOne({ companyId: company._id }).lean();
    expect(firstEvent).toMatchObject({
      eventType: 'ARCHIVED',
      performedById: people['Sales Manager'],
      createdAt: persistedArchived.archivedAt,
    });
    const lifecycleHistory = await request(app)
      .get(`/api/v1/companies/${company.id}/lifecycle-history`)
      .set('Authorization', as('Sales Representative'));
    expect(lifecycleHistory.status).toBe(200);
    expect(lifecycleHistory.body.data.history).toMatchObject([
      {
        eventType: 'ARCHIVED',
        performedBy: { id: String(people['Sales Manager']), role: 'Sales Manager' },
      },
    ]);
    await expect(
      request(app)
        .patch(`/api/v1/companies/${company.id}`)
        .set('Authorization', as('Admin'))
        .send({ expectedRevision: 2, status: 'Inactive' }),
    ).resolves.toMatchObject({ status: 409, body: { error: { code: 'INVALID_LIFECYCLE_STATE' } } });
    const repeatedArchive = await request(app)
      .post(`/api/v1/companies/${company.id}/archive`)
      .set('Authorization', as('Admin'))
      .send({ expectedRevision: 2 });
    expect(repeatedArchive.status).toBe(409);
    expect(repeatedArchive.body.error.code).toBe('INVALID_LIFECYCLE_STATE');
    expect(await CompanyLifecycleEvent.countDocuments({ companyId: company._id })).toBe(1);

    const reactivated = await request(app)
      .post(`/api/v1/companies/${company.id}/reactivation`)
      .set('Authorization', as('Admin'))
      .send({ expectedRevision: 2 });
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.data.company).toMatchObject({ revision: 3, archivedAt: null });
    expect((await Company.findById(company._id).lean()).archivedAt).toBeNull();
    expect(
      (await request(app).get('/api/v1/companies').set('Authorization', as('Admin'))).body.data
        .companies,
    ).toHaveLength(1);
    expect(
      (
        await request(app)
          .get('/api/v1/companies')
          .set('Authorization', as('Admin'))
          .query({ archiveStatus: 'archived' })
      ).body.data.companies,
    ).toEqual([]);
    expect(
      await CompanyLifecycleEvent.find({ companyId: company._id }).sort({ createdAt: 1 }).lean(),
    ).toMatchObject([
      { eventType: 'ARCHIVED', performedById: people['Sales Manager'] },
      { eventType: 'REACTIVATED', performedById: people.Admin },
    ]);
  });

  it('restricts archive/reactivation and representative-selector access to Admin and Sales Managers', async () => {
    const company = await createCompany('Lifecycle authorization');
    for (const role of ['Sales Representative', 'Marketing Manager']) {
      const archived = await request(app)
        .post(`/api/v1/companies/${company.id}/archive`)
        .set('Authorization', as(role))
        .send({ expectedRevision: 1 });
      expect(archived.status, `${role} archive`).toBe(403);
      const reactivated = await request(app)
        .post(`/api/v1/companies/${company.id}/reactivation`)
        .set('Authorization', as(role))
        .send({ expectedRevision: 1 });
      expect(reactivated.status, `${role} reactivate`).toBe(403);
      expect(
        (
          await request(app)
            .get('/api/v1/companies/sales-representatives')
            .set('Authorization', as(role))
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .get('/api/v1/companies')
            .query({ archiveStatus: 'all' })
            .set('Authorization', as(role))
        ).status,
      ).toBe(403);
    }
    const representatives = await request(app)
      .get('/api/v1/companies/sales-representatives')
      .set('Authorization', as('Admin'));
    expect(representatives.status).toBe(200);
    expect(representatives.body.data.representatives).toEqual(
      expect.arrayContaining([
        { id: String(people['Sales Representative']), email: 'sales.representative@example.test' },
        {
          id: String(people['Second Representative']),
          email: 'second.representative@example.test',
        },
      ]),
    );
    expect(representatives.body.data.representatives).toHaveLength(2);
    expect(
      (
        await request(app)
          .delete(`/api/v1/companies/${company.id}`)
          .set('Authorization', as('Admin'))
      ).status,
    ).toBe(404);
  });

  it('returns only Marketing Manager profile fields on list and detail', async () => {
    const company = await createCompany('Marketing Profile', people['Sales Representative'], {
      website: 'https://profile.example',
      status: 'Customer',
      size: 'Medium',
      industry: 'Jewellery',
      location: { country: 'India', state: 'Gujarat', city: 'Surat' },
    });
    const allowedFields = new Set([
      '_id',
      'name',
      'website',
      'status',
      'size',
      'industry',
      'location',
      'createdAt',
      'updatedAt',
    ]);
    for (const result of [
      await request(app).get('/api/v1/companies').set('Authorization', as('Marketing Manager')),
      await request(app)
        .get(`/api/v1/companies/${company.id}`)
        .set('Authorization', as('Marketing Manager')),
    ]) {
      expect(result.status).toBe(200);
      const profile = result.body.data.company ?? result.body.data.companies[0];
      expect(Object.keys(profile).every((key) => allowedFields.has(key))).toBe(true);
      expect(profile).toMatchObject({
        name: 'Marketing Profile',
        website: 'https://profile.example',
        status: 'Customer',
        size: 'Medium',
        industry: 'Jewellery',
        location: { country: 'India', state: 'Gujarat', city: 'Surat' },
      });
      for (const field of ['assignedRepId', 'createdById', 'normalizedName', 'normalizedDomain']) {
        expect(profile).not.toHaveProperty(field);
      }
    }
  });

  it('does not disclose another representative company through duplicate detection', async () => {
    const inaccessible = await createCompany('Private Jewelers', people['Second Representative'], {
      normalizedName: 'private jewelers',
      normalizedDomain: 'private.example',
      website: 'https://private.example',
    });
    const response = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Sales Representative'))
      .send({ name: 'Private Jewelers', website: 'https://private.example' });

    // The inaccessible record is outside this role's duplicate scope, so the response
    // has no candidate details. The new record is created in the representative's scope.
    expect(response.status).toBe(201);
    expect(response.body.data).not.toHaveProperty('candidates');
    expect(response.body.data.company.assignedRepId).toBe(String(people['Sales Representative']));
    expect(await Company.countDocuments({ normalizedDomain: 'private.example' })).toBe(2);
    expect(inaccessible.assignedRepId.toString()).toBe(String(people['Second Representative']));
  });

  it('does not create a company for an accessible representative duplicate', async () => {
    await createCompany('Assigned Jewelers', people['Sales Representative'], {
      normalizedName: 'assigned jewelers',
      normalizedDomain: 'assigned.example',
    });
    const response = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Sales Representative'))
      .send({ name: 'Assigned Jewelers', website: 'https://assigned.example' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('DUPLICATE_COMPANY_CANDIDATES');
    expect(response.body.data.candidates.map((candidate) => candidate.name)).toEqual([
      'Assigned Jewelers',
    ]);
    expect(await Company.countDocuments({ normalizedDomain: 'assigned.example' })).toBe(1);
  });
  it('applies role scope before counts, filters/search, pagination, stable sorting, and detail projection', async () => {
    await createCompany('Alpha', people['Sales Representative'], {
      industry: 'Jewellery',
      location: { country: 'India' },
    });
    await createCompany('Beta', people.Admin, {
      normalizedDomain: 'beta.example',
      industry: 'Retail',
    });
    const admin = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .query({ search: 'BETA', industry: 'Retail', page: '1' });
    expect(admin.body.data.companies).toHaveLength(1);
    expect(admin.body.meta.pagination.total).toBe(1);
    const rep = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Sales Representative'));
    expect(rep.body.data.companies).toHaveLength(1);
    expect(rep.body.meta.pagination.limit).toBe(20);
    const inaccessible = await request(app)
      .get(`/api/v1/companies/${String((await Company.findOne({ normalizedName: 'beta' }))._id)}`)
      .set('Authorization', as('Sales Representative'));
    expect(inaccessible.status).toBe(404);
    const marketing = await request(app)
      .get('/api/v1/companies')
      .set('Authorization', as('Marketing Manager'));
    expect(marketing.body.data.companies[0]).not.toHaveProperty('assignedRepId');
    expect(marketing.body.data.companies[0]).not.toHaveProperty('createdById');
    expect(
      (
        await request(app)
          .get('/api/v1/companies')
          .set('Authorization', as('Admin'))
          .query({ limit: 101 })
      ).status,
    ).toBe(400);
  });
  it('requires authentication and rejects invalid filters and unknown fields', async () => {
    expect((await request(app).get('/api/v1/companies')).status).toBe(401);
    expect(
      (
        await request(app)
          .get('/api/v1/companies')
          .set('Authorization', as('Admin'))
          .query({ sortBy: 'passwordHash' })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/companies')
          .set('Authorization', as('Admin'))
          .send({
            name: 'A',
            assignedRepId: String(people['Sales Representative']),
            createdAt: new Date(),
          })
      ).status,
    ).toBe(400);
  });

  it('edits assigned and organization wide companies, normalizes changes, rejects protected fields, and detects duplicates', async () => {
    const company = await createCompany('Old House', people['Sales Representative'], {
      normalizedName: 'old house',
      normalizedDomain: 'old.example',
      website: 'https://old.example',
    });
    const changed = await request(app)
      .patch(`/api/v1/companies/${company.id}`)
      .set('Authorization', as('Sales Representative'))
      .send({
        expectedRevision: 1,
        name: '  Ｇold   House  ',
        website: 'https://books.example/path',
      });
    expect(changed.status).toBe(200);
    expect(changed.body.data.company).toMatchObject({
      name: 'Gold House',
      website: 'https://books.example/path',
      revision: 2,
    });
    expect(
      await Company.findById(company.id).select('+normalizedName +normalizedDomain'),
    ).toMatchObject({
      normalizedName: 'gold house',
      normalizedDomain: 'books.example',
    });

    const managerUpdate = await request(app)
      .patch(`/api/v1/companies/${company.id}`)
      .set('Authorization', as('Sales Manager'))
      .send({ expectedRevision: 2, status: 'Customer' });
    expect(managerUpdate.status).toBe(200);
    const adminUpdate = await request(app)
      .patch(`/api/v1/companies/${company.id}`)
      .set('Authorization', as('Admin'))
      .send({ expectedRevision: 3, industry: 'Jewellery' });
    expect(adminUpdate.status).toBe(200);
    expect(
      (
        await request(app)
          .patch(`/api/v1/companies/${company.id}`)
          .set('Authorization', as('Marketing Manager'))
          .send({ expectedRevision: 4, status: 'Inactive' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/companies/${company.id}`)
          .set('Authorization', as('Sales Representative', people['Second Representative']))
          .send({ expectedRevision: 4, status: 'Inactive' })
      ).status,
    ).toBe(404);
    for (const protectedField of [
      'assignedRepId',
      'createdById',
      'createdAt',
      'normalizedName',
      'revision',
    ]) {
      const response = await request(app)
        .patch(`/api/v1/companies/${company.id}`)
        .set('Authorization', as('Admin'))
        .send({ expectedRevision: 4, [protectedField]: String(people.Admin), status: 'Inactive' });
      expect(response.status, protectedField).toBe(400);
    }
    const invalid = await request(app)
      .patch(`/api/v1/companies/${company.id}`)
      .set('Authorization', as('Admin'))
      .send({ expectedRevision: 4, status: 'Unknown' });
    expect(invalid.status).toBe(400);

    const sameCompany = await request(app)
      .patch(`/api/v1/companies/${company.id}`)
      .set('Authorization', as('Admin'))
      .send({ expectedRevision: 4, name: 'Gold House' });
    expect(sameCompany.status).toBe(200);

    await createCompany('Other', people.Admin, {
      normalizedName: 'other',
      normalizedDomain: 'taken.example',
    });
    const domainDuplicate = await request(app)
      .patch(`/api/v1/companies/${company.id}`)
      .set('Authorization', as('Admin'))
      .send({ expectedRevision: 5, website: 'taken.example' });
    expect(domainDuplicate.status).toBe(409);
    expect(domainDuplicate.body.error.code).toBe('DUPLICATE_COMPANY_CANDIDATES');
    const nameDuplicate = await request(app)
      .patch(`/api/v1/companies/${company.id}`)
      .set('Authorization', as('Admin'))
      .send({ expectedRevision: 5, name: 'Other' });
    expect(nameDuplicate.status).toBe(409);
    const unrelated = await request(app)
      .patch(`/api/v1/companies/${company.id}`)
      .set('Authorization', as('Admin'))
      .send({ expectedRevision: 5, industry: 'Retail' });
    expect(unrelated.status).toBe(200);
  });

  it('rejects an empty location update without changing profile data or revision', async () => {
    const company = await createCompany('Location Validation', people['Sales Representative'], {
      normalizedName: 'location validation',
      status: 'Customer',
      location: { country: 'India', state: 'Gujarat', city: 'Surat' },
    });
    const before = await Company.findById(company._id).lean();
    const rejected = await request(app)
      .patch(`/api/v1/companies/${company.id}`)
      .set('Authorization', as('Sales Representative'))
      .send({ expectedRevision: 1, location: {} });

    expect(rejected.status).toBe(400);
    expect(rejected.body.error.code).toBe('INVALID_REQUEST');
    expect(await Company.findById(company._id).lean()).toEqual(before);

    const partialClear = await request(app)
      .patch(`/api/v1/companies/${company.id}`)
      .set('Authorization', as('Sales Representative'))
      .send({ expectedRevision: 1, location: { city: '' } });
    expect(partialClear.status).toBe(200);
    expect(partialClear.body.data.company).toMatchObject({ revision: 2 });
    expect((await Company.findById(company._id).lean()).location).toEqual({
      country: 'India',
      state: 'Gujarat',
      city: '',
    });
  });

  it('atomically compares revisions so only one concurrent profile update succeeds', async () => {
    const company = await createCompany('Concurrency', people['Sales Representative'], {
      normalizedName: 'concurrency',
    });
    const requests = ['Jewellery', 'Retail'].map((industry) =>
      request(app)
        .patch(`/api/v1/companies/${company.id}`)
        .set('Authorization', as('Admin'))
        .send({ expectedRevision: 1, industry }),
    );
    const responses = await Promise.all(requests);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(responses.find((response) => response.status === 409).body.error.code).toBe(
      'VERSION_CONFLICT',
    );
    expect((await Company.findById(company.id)).revision).toBe(2);
  });

  it('allows only one synchronized reassignment using the same expected revision', async () => {
    const created = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .send({ name: 'Reassignment Race', assignedRepId: String(people['Sales Representative']) });
    const companyId = created.body.data.company._id;
    const barrier = createReadBarrier(2);
    const synchronizedCompanies = {
      ...companyRepository,
      async findByIdInSession(...args) {
        const company = await companyRepository.findByIdInSession(...args);
        await barrier();
        return company;
      },
    };
    const synchronizedApp = createCompaniesAppWithRepository(synchronizedCompanies);
    const outcomes = await Promise.all(
      [0, 1].map(() =>
        request(synchronizedApp)
          .patch(`/api/v1/companies/${companyId}/assignment`)
          .set('Authorization', as('Admin'))
          .send({
            assignedRepId: String(people['Second Representative']),
            expectedRevision: 1,
            reason: 'Coverage realignment',
          }),
      ),
    );

    expect(outcomes.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(outcomes.find(({ status }) => status === 409).body.error.code).toBe('VERSION_CONFLICT');
    expect(outcomes.find(({ status }) => status === 200).body.data.company.revision).toBe(2);
    const finalCompany = await Company.findById(companyId);
    expect(finalCompany.revision).toBe(2);
    expect(String(finalCompany.assignedRepId)).toBe(String(people['Second Representative']));
    const history = await CompanyOwnershipEvent.find({ companyId }).sort({ createdAt: 1 }).lean();
    expect(history.map(({ eventType }) => eventType)).toEqual([
      'INITIAL_ASSIGNMENT',
      'REASSIGNMENT',
    ]);
    expect(history).toHaveLength(2);
  });

  it('serializes a synchronized profile update and reassignment against the same revision', async () => {
    const created = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .send({
        name: 'Profile Assignment Race',
        assignedRepId: String(people['Sales Representative']),
      });
    const companyId = created.body.data.company._id;
    const barrier = createReadBarrier(2);
    const synchronizedCompanies = {
      ...companyRepository,
      async findForUpdate(...args) {
        const company = await companyRepository.findForUpdate(...args);
        await barrier();
        return company;
      },
      async findByIdInSession(...args) {
        const company = await companyRepository.findByIdInSession(...args);
        await barrier();
        return company;
      },
    };
    const synchronizedApp = createCompaniesAppWithRepository(synchronizedCompanies);
    const [profile, assignment] = await Promise.all([
      request(synchronizedApp)
        .patch(`/api/v1/companies/${companyId}`)
        .set('Authorization', as('Admin'))
        .send({ expectedRevision: 1, name: 'Profile Won' }),
      request(synchronizedApp)
        .patch(`/api/v1/companies/${companyId}/assignment`)
        .set('Authorization', as('Admin'))
        .send({
          assignedRepId: String(people['Second Representative']),
          expectedRevision: 1,
          reason: 'Coverage realignment',
        }),
    ]);

    expect([profile.status, assignment.status].sort()).toEqual([200, 409]);
    const conflict = profile.status === 409 ? profile : assignment;
    expect(conflict.body.error.code).toBe('VERSION_CONFLICT');
    const finalCompany = await Company.findById(companyId);
    expect(finalCompany.revision).toBe(2);
    const history = await CompanyOwnershipEvent.find({ companyId }).sort({ createdAt: 1 }).lean();
    if (assignment.status === 200) {
      expect(assignment.body.data.company.revision).toBe(2);
      expect(finalCompany.name).toBe('Profile Assignment Race');
      expect(String(finalCompany.assignedRepId)).toBe(String(people['Second Representative']));
      expect(history.map(({ eventType }) => eventType)).toEqual([
        'INITIAL_ASSIGNMENT',
        'REASSIGNMENT',
      ]);
    } else {
      expect(profile.body.data.company.revision).toBe(2);
      expect(finalCompany.name).toBe('Profile Won');
      expect(String(finalCompany.assignedRepId)).toBe(String(people['Sales Representative']));
      expect(history.map(({ eventType }) => eventType)).toEqual(['INITIAL_ASSIGNMENT']);
    }
  });

  it('reassigns in a transaction and scopes complete history to the current representative', async () => {
    const createdCompany = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .send({ name: 'Reassignment', assignedRepId: String(people['Sales Representative']) });
    const company = await Company.findById(createdCompany.body.data.company._id);
    const created = await request(app)
      .patch(`/api/v1/companies/${company.id}/assignment`)
      .set('Authorization', as('Admin'))
      .send({
        assignedRepId: String(people['Second Representative']),
        expectedRevision: 1,
        reason: 'Coverage realignment',
      });
    expect(created.status).toBe(200);
    expect(created.body.data.company).toMatchObject({
      assignedRepId: String(people['Second Representative']),
      revision: 2,
    });
    expect(
      await CompanyOwnershipEvent.find({ companyId: company._id }).sort({ createdAt: 1 }),
    ).toMatchObject([
      {
        previousRepId: null,
        newRepId: people['Sales Representative'],
        eventType: 'INITIAL_ASSIGNMENT',
      },
      {
        previousRepId: people['Sales Representative'],
        newRepId: people['Second Representative'],
        eventType: 'REASSIGNMENT',
        reason: 'Coverage realignment',
      },
    ]);
    const history = await request(app)
      .get(`/api/v1/companies/${company.id}/ownership-history`)
      .set('Authorization', as('Sales Representative', people['Second Representative']));
    expect(history.status).toBe(200);
    expect(history.body.data.history).toHaveLength(2);
    expect(history.body.meta.pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });
    expect(JSON.stringify(history.body)).not.toMatch(/password|secret|token|session|email/iu);
    for (const method of ['put', 'delete']) {
      const sendRequest = request(app)[method];
      const response = await sendRequest(`/api/v1/companies/${company.id}/ownership-history`).set(
        'Authorization',
        as('Admin'),
      );
      expect(response.status).toBe(404);
    }
    expect(
      (
        await request(app)
          .get(`/api/v1/companies/${company.id}/ownership-history`)
          .set('Authorization', as('Sales Representative'))
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/companies/${company.id}/ownership-history`)
          .set('Authorization', as('Marketing Manager'))
      ).status,
    ).toBe(403);
    for (const role of ['Admin', 'Sales Manager']) {
      expect(
        (
          await request(app)
            .get(`/api/v1/companies/${company.id}/ownership-history`)
            .set('Authorization', as(role))
        ).status,
      ).toBe(200);
    }
  });

  it('rejects invalid or unchanged reassignment, denied roles, and stale assignment revisions', async () => {
    const company = await createCompany('Assignment validation', people['Sales Representative'], {
      normalizedName: 'assignment validation',
    });
    const payload = {
      expectedRevision: 1,
      assignedRepId: String(people['Second Representative']),
      reason: 'Coverage realignment',
    };
    const invalidObjectId = await request(app)
      .patch(`/api/v1/companies/${company.id}/assignment`)
      .set('Authorization', as('Admin'))
      .send({ ...payload, assignedRepId: 'not-an-object-id' });
    expect(invalidObjectId.status).toBe(400);
    const missingRepresentative = await request(app)
      .patch(`/api/v1/companies/${company.id}/assignment`)
      .set('Authorization', as('Admin'))
      .send({ expectedRevision: 1, reason: payload.reason });
    expect(missingRepresentative.status).toBe(400);
    const missingReason = await request(app)
      .patch(`/api/v1/companies/${company.id}/assignment`)
      .set('Authorization', as('Admin'))
      .send({ expectedRevision: 1, assignedRepId: payload.assignedRepId });
    expect(missingReason.status).toBe(400);
    for (const role of ['Sales Representative', 'Marketing Manager']) {
      expect(
        (
          await request(app)
            .patch(`/api/v1/companies/${company.id}/assignment`)
            .set('Authorization', as(role))
            .send(payload)
        ).status,
      ).toBe(403);
    }
    expect(
      (
        await request(app)
          .patch(`/api/v1/companies/${company.id}/assignment`)
          .set('Authorization', as('Admin'))
          .send({ ...payload, assignedRepId: String(people['Other Representative']) })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .patch(`/api/v1/companies/${company.id}/assignment`)
          .set('Authorization', as('Sales Manager'))
          .send({ ...payload, assignedRepId: String(people['Sales Representative']) })
      ).status,
    ).toBe(400);
    const changed = await request(app)
      .patch(`/api/v1/companies/${company.id}/assignment`)
      .set('Authorization', as('Sales Manager'))
      .send(payload);
    expect(changed.status).toBe(200);
    const stale = await request(app)
      .patch(`/api/v1/companies/${company.id}/assignment`)
      .set('Authorization', as('Admin'))
      .send({ ...payload, assignedRepId: String(people['Sales Representative']) });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('creates initial assignment history with companies and backfills legacy history idempotently', async () => {
    const created = await request(app)
      .post('/api/v1/companies')
      .set('Authorization', as('Admin'))
      .send({ name: 'Initial History', assignedRepId: String(people['Sales Representative']) });
    expect(created.status).toBe(201);
    const createdCompanyId = created.body.data.company._id;
    expect(created.body.data.company.revision).toBe(1);
    const initial = await CompanyOwnershipEvent.findOne({ companyId: createdCompanyId }).lean();
    expect(initial).toMatchObject({
      previousRepId: null,
      newRepId: people['Sales Representative'],
      eventType: 'INITIAL_ASSIGNMENT',
      performedById: people.Admin,
      createdAt: new Date(created.body.data.company.createdAt),
    });

    const legacy = await createCompany('Legacy', people['Sales Representative'], {
      normalizedName: 'legacy',
      revision: undefined,
      createdAt: new Date('2024-01-02T03:04:05.000Z'),
    });
    await Company.updateOne({ _id: legacy._id }, { $unset: { revision: 1 } });
    const backfill = createOwnershipHistoryBackfill({
      companies: (await import('./company.repository.js')).companyRepository,
      ownershipEvents: (await import('./companyOwnershipEvent.repository.js'))
        .companyOwnershipEventRepository,
      employeeDirectory: authRuntime.employeeDirectory,
    });
    const dryRun = await backfill.run({ dryRun: true, batchSize: 1 });
    expect(dryRun.inserted).toBeGreaterThanOrEqual(1);
    expect(await CompanyOwnershipEvent.countDocuments({ companyId: legacy._id })).toBe(0);
    const applied = await backfill.run({ dryRun: false, batchSize: 1 });
    expect(applied.inserted).toBeGreaterThanOrEqual(1);
    expect((await Company.findById(legacy._id)).revision).toBe(1);
    const legacyEvent = await CompanyOwnershipEvent.findOne({ companyId: legacy._id }).lean();
    expect(legacyEvent).toMatchObject({
      companyId: legacy._id,
      previousRepId: null,
      newRepId: people['Sales Representative'],
      eventType: 'INITIAL_ASSIGNMENT',
      performedById: people.Admin,
      createdAt: new Date('2024-01-02T03:04:05.000Z'),
    });
    const rerun = await backfill.run({ dryRun: false, batchSize: 1 });
    expect(rerun.alreadyPresent).toBeGreaterThanOrEqual(1);
    expect(await CompanyOwnershipEvent.countDocuments({ companyId: legacy._id })).toBe(1);
  });

  it('reports missing representative, wrong representative role, and missing creator references', async () => {
    const missingRepId = new mongoose.Types.ObjectId();
    const missingCreatorId = new mongoose.Types.ObjectId();
    const missingRep = await createCompany('Missing Representative', missingRepId, {
      normalizedName: 'missing representative',
    });
    const wrongRole = await createCompany('Wrong Representative Role', people.Admin, {
      normalizedName: 'wrong representative role',
    });
    const missingCreator = await createCompany('Missing Creator', people['Sales Representative'], {
      normalizedName: 'missing creator',
      createdById: missingCreatorId,
    });
    const backfill = createOwnershipHistoryBackfill({
      companies: companyRepository,
      ownershipEvents: companyOwnershipEventRepository,
      employeeDirectory: authRuntime.employeeDirectory,
    });

    const result = await backfill.run({ dryRun: false });
    const invalidByCompany = new Map(
      result.invalidReferences.map((item) => [item.companyId, item]),
    );
    expect(invalidByCompany.get(String(missingRep._id))).toMatchObject({
      missingAssignedRep: true,
      assignedRepRoleInvalid: false,
      missingCreator: false,
    });
    expect(invalidByCompany.get(String(wrongRole._id))).toMatchObject({
      missingAssignedRep: false,
      assignedRepRoleInvalid: true,
      missingCreator: false,
    });
    expect(invalidByCompany.get(String(missingCreator._id))).toMatchObject({
      missingAssignedRep: false,
      assignedRepRoleInvalid: false,
      missingCreator: true,
    });
    expect(result.inserted).toBe(0);
    expect(await CompanyOwnershipEvent.countDocuments()).toBe(0);
  });

  it('reports absent and malformed legacy references and invalid creation timestamps without history', async () => {
    const objectId = () => new mongoose.Types.ObjectId();
    const makeLegacy = (name, overrides = {}) => ({
      _id: objectId(),
      name,
      normalizedName: name.toLowerCase(),
      status: 'Prospect',
      assignedRepId: people['Sales Representative'],
      createdById: people.Admin,
      createdAt: new Date('2024-03-04T05:06:07.000Z'),
      updatedAt: new Date('2024-03-04T05:06:07.000Z'),
      ...overrides,
    });
    const missingAssigned = makeLegacy('Missing assigned representative');
    delete missingAssigned.assignedRepId;
    const missingCreator = makeLegacy('Missing creator');
    delete missingCreator.createdById;
    const malformedRep = makeLegacy('Malformed representative', {
      assignedRepId: 'not-an-object-id',
    });
    const malformedCreator = makeLegacy('Malformed creator', {
      createdById: 'not-a-user-id',
    });
    const missingCreatedAt = makeLegacy('Missing timestamp');
    delete missingCreatedAt.createdAt;
    const invalidCreatedAt = makeLegacy('Invalid timestamp', { createdAt: 'not-a-date' });

    await Company.collection.insertMany([
      missingAssigned,
      missingCreator,
      malformedRep,
      malformedCreator,
      missingCreatedAt,
      invalidCreatedAt,
    ]);
    const backfill = createOwnershipHistoryBackfill({
      companies: companyRepository,
      ownershipEvents: companyOwnershipEventRepository,
      employeeDirectory: authRuntime.employeeDirectory,
    });

    const result = await backfill.run({ dryRun: false });
    const invalidByCompany = new Map(
      result.invalidReferences.map((item) => [item.companyId, item]),
    );
    expect(invalidByCompany.get(String(missingAssigned._id))).toMatchObject({
      missingAssignedRep: true,
      invalidAssignedRepReference: false,
    });
    expect(invalidByCompany.get(String(missingCreator._id))).toMatchObject({
      missingCreator: true,
      invalidCreatorReference: false,
    });
    expect(invalidByCompany.get(String(malformedRep._id))).toMatchObject({
      missingAssignedRep: false,
      invalidAssignedRepReference: true,
    });
    expect(invalidByCompany.get(String(malformedCreator._id))).toMatchObject({
      missingCreator: false,
      invalidCreatorReference: true,
    });
    expect(invalidByCompany.get(String(missingCreatedAt._id))).toMatchObject({
      invalidCreatedAt: true,
    });
    expect(invalidByCompany.get(String(invalidCreatedAt._id))).toMatchObject({
      invalidCreatedAt: true,
    });
    expect(result.inserted).toBe(0);
    expect(await CompanyOwnershipEvent.countDocuments()).toBe(0);
  });

  it('skips an initial ownership event that exists before backfill starts', async () => {
    const company = await createCompany('Already Backfilled', people['Sales Representative'], {
      normalizedName: 'already backfilled',
    });
    const originalEvent = {
      companyId: company._id,
      previousRepId: null,
      newRepId: people['Sales Representative'],
      eventType: 'INITIAL_ASSIGNMENT',
      performedById: people.Admin,
      createdAt: company.createdAt,
    };
    await companyOwnershipEventRepository.appendInitialIfAbsent(originalEvent);
    const backfill = createOwnershipHistoryBackfill({
      companies: companyRepository,
      ownershipEvents: companyOwnershipEventRepository,
      employeeDirectory: authRuntime.employeeDirectory,
    });

    const result = await backfill.run({ dryRun: false });
    expect(result).toMatchObject({ inserted: 0, alreadyPresent: 1, invalidReferences: [] });
    expect(await CompanyOwnershipEvent.countDocuments({ companyId: company._id })).toBe(1);
    expect(
      await CompanyOwnershipEvent.countDocuments({
        companyId: company._id,
        eventType: 'REASSIGNMENT',
      }),
    ).toBe(0);
  });

  it('keeps dry-run revisions unchanged and creates no event collection or indexes', async () => {
    const isolatedUri = new URL(env.MONGODB_URI);
    isolatedUri.pathname = `/mp_backfill_dryrun_${randomUUID().slice(0, 12)}`;
    const isolated = await mongoose
      .createConnection(isolatedUri.toString(), {
        serverSelectionTimeoutMS: 3000,
        autoIndex: false,
        autoCreate: false,
      })
      .asPromise();
    try {
      const EventModel = isolated.model(
        'DryRunCompanyOwnershipEvent',
        CompanyOwnershipEvent.schema,
        'companyOwnershipEvents',
      );
      const isolatedEvents = createCompanyOwnershipEventRepository(EventModel);
      const legacy = {
        _id: new mongoose.Types.ObjectId(),
        assignedRepId: people['Sales Representative'],
        createdById: people.Admin,
        createdAt: new Date('2024-02-03T04:05:06.000Z'),
        revision: 7,
      };
      let listed = false;
      const setRevisionIfMissing = vi.fn();
      const backfill = createOwnershipHistoryBackfill({
        companies: {
          async listForOwnershipBackfill() {
            if (listed) return [];
            listed = true;
            return [legacy];
          },
          setRevisionIfMissing,
        },
        ownershipEvents: isolatedEvents,
        employeeDirectory: {
          async getSafeUserProjections(ids) {
            return ids.map((id) => ({
              id,
              role:
                id === String(people['Sales Representative']) ? 'Sales Representative' : 'Admin',
            }));
          },
        },
      });

      const result = await backfill.run({ dryRun: true });
      expect(result).toMatchObject({ dryRun: true, scanned: 1, inserted: 1 });
      expect(legacy.revision).toBe(7);
      expect(setRevisionIfMissing).not.toHaveBeenCalled();
      expect(
        await isolated.db.listCollections({ name: 'companyOwnershipEvents' }).toArray(),
      ).toEqual([]);
    } finally {
      await isolated.dropDatabase();
      await isolated.close();
    }
  });

  it('rolls back reassignment after an application-level ownership append failure', async () => {
    const company = await createCompany('Rollback', people['Sales Representative'], {
      normalizedName: 'rollback',
    });
    const failingEvents = {
      append: async () => {
        throw new Error('simulated application-level append failure');
      },
      appendInitialIfAbsent: (...args) =>
        companyOwnershipEventRepository.appendInitialIfAbsent(...args),
      hasInitial: (...args) => companyOwnershipEventRepository.hasInitial(...args),
      readForCompany: (...args) => companyOwnershipEventRepository.readForCompany(...args),
      countForCompany: (...args) => companyOwnershipEventRepository.countForCompany(...args),
    };
    const service = createCompaniesService({
      companies: companyRepository,
      ownershipEvents: failingEvents,
      employeeDirectory: authRuntime.employeeDirectory,
      withTransaction: withDatabaseTransaction,
    });
    await expect(
      service.reassign({
        companyId: String(company._id),
        assignedRepId: String(people['Second Representative']),
        expectedRevision: 1,
        reason: 'Coverage realignment',
        actor: { role: 'Admin', userId: String(people.Admin) },
      }),
    ).rejects.toThrow('simulated application-level append failure');
    const unchanged = await Company.findById(company._id);
    expect(String(unchanged.assignedRepId)).toBe(String(people['Sales Representative']));
    expect(unchanged.revision).toBe(1);
    expect(await CompanyOwnershipEvent.countDocuments({ companyId: company._id })).toBe(0);
  });
});
