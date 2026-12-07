import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../../../config/env.js';
import { createCompaniesRuntime } from '../index.js';
import { Company } from './company.model.js';
import { User } from '../../identity/infrastructure/user.model.js';
import { userRepository } from '../../identity/infrastructure/user.repository.js';
import { createEmployeeDirectory } from '../../identity/application/employeeDirectory.js';
import { createCompaniesRouter } from '../../../transport/routes/companies.routes.js';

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
    ...overrides,
  });
}

describe('Companies API MongoDB integration', () => {
  let connected = false;
  beforeAll(async () => {
    await mongoose.connect(testUri.toString(), { serverSelectionTimeoutMS: 3000 });
    connected = true;
    await Promise.all([Company.init(), User.init()]);
  });
  beforeEach(async () => {
    await Company.deleteMany({});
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
    expect(JSON.stringify(response.body)).not.toContain('Private Jewelers');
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
});
