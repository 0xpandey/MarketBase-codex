import { Router } from 'express';
import { z } from 'zod';
import {
  CompanyAssignmentError,
  CompanyLifecycleConflictError,
  CompanyVersionConflictError,
  DuplicateCompanyCandidatesError,
} from '../../modules/companies/index.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { sendJson } from '../http/responses/sendJson.js';

const roles = ['Admin', 'Sales Manager', 'Sales Representative', 'Marketing Manager'];
const createSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    website: z.string().max(2048).optional(),
    industry: z.string().trim().max(100).optional(),
    status: z.enum(['Prospect', 'Customer', 'Inactive']).optional(),
    size: z.enum(['Small', 'Medium', 'Large']).optional(),
    assignedRepId: z
      .string()
      .regex(/^[a-f\d]{24}$/iu)
      .optional(),
    location: z
      .object({
        country: z.string().trim().max(100).optional(),
        state: z.string().trim().max(100).optional(),
        city: z.string().trim().max(100).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
const updateSchema = z
  .object({
    expectedRevision: z.number().int().min(1),
    name: z.string().trim().min(1).max(200).optional(),
    website: z.string().max(2048).optional(),
    industry: z.string().trim().max(100).optional(),
    status: z.enum(['Prospect', 'Customer', 'Inactive']).optional(),
    size: z.enum(['Small', 'Medium', 'Large']).optional(),
    location: z
      .object({
        country: z.string().trim().max(100).optional(),
        state: z.string().trim().max(100).optional(),
        city: z.string().trim().max(100).optional(),
      })
      .strict()
      .refine((location) => Object.keys(location).length > 0)
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).some((key) => key !== 'expectedRevision'));
const assignmentSchema = z
  .object({
    assignedRepId: z.string().regex(/^[a-f\d]{24}$/iu),
    expectedRevision: z.number().int().min(1),
    reason: z.string().trim().min(1),
  })
  .strict();
const historyQuerySchema = z
  .object({
    page: z
      .string()
      .regex(/^[1-9]\d{0,8}$/u)
      .optional(),
    limit: z
      .string()
      .regex(/^[1-9]\d{0,2}$/u)
      .optional(),
  })
  .strict();
const lifecycleSchema = z.object({ expectedRevision: z.number().int().min(1) }).strict();
const listSchema = z
  .object({
    page: z
      .string()
      .regex(/^[1-9]\d{0,8}$/u)
      .optional(),
    limit: z
      .string()
      .regex(/^[1-9]\d{0,2}$/u)
      .optional(),
    search: z.string().trim().min(1).max(100).optional(),
    status: z.enum(['Prospect', 'Customer', 'Inactive']).optional(),
    size: z.enum(['Small', 'Medium', 'Large']).optional(),
    industry: z.string().trim().min(1).max(100).optional(),
    country: z.string().trim().min(1).max(100).optional(),
    state: z.string().trim().min(1).max(100).optional(),
    city: z.string().trim().min(1).max(100).optional(),
    assignedRepId: z
      .string()
      .regex(/^[a-f\d]{24}$/iu)
      .optional(),
    archiveStatus: z.enum(['active', 'archived', 'all']).optional(),
    sortBy: z.enum(['name', 'createdAt', 'status', 'size', 'industry']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  })
  .strict();
const allowed = new Set(roles);
const salesRoles = new Set(['Admin', 'Sales Manager', 'Sales Representative']);

function invalid(response) {
  return sendJson(response, 400, {
    error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' },
  });
}
function denied(response) {
  return sendJson(response, 403, {
    error: { code: 'FORBIDDEN', message: 'This action is not permitted.' },
  });
}
function serialize(company, marketing = false) {
  if (!company) return company;
  company = company.toObject?.() ?? company;
  const result = { ...company, _id: String(company._id) };
  delete result.normalizedName;
  delete result.normalizedDomain;
  delete result.archivedById;
  if (result.assignedRepId) result.assignedRepId = String(result.assignedRepId);
  if (result.createdById) result.createdById = String(result.createdById);
  if (marketing) {
    delete result.assignedRepId;
    delete result.createdById;
    delete result.revision;
    delete result.archivedAt;
  }
  return result;
}

export function createCompaniesRouter({ authRuntime, companiesRuntime }) {
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.use(createAccessTokenMiddleware({ auth: authRuntime.auth }));
  router.use((request, response, next) =>
    allowed.has(request.auth?.role) ? next() : denied(response),
  );
  router.post('/', async (request, response, next) => {
    if (!salesRoles.has(request.auth.role)) return denied(response);
    const parsed = createSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    if (request.auth.role === 'Sales Representative' && parsed.data.assignedRepId)
      return denied(response);
    try {
      const company = await companiesRuntime.create({ input: parsed.data, actor: request.auth });
      return sendJson(response, 201, {
        data: { company: serialize(company.toObject?.() ?? company) },
      });
    } catch (error) {
      if (error instanceof TypeError) return invalid(response);
      if (error instanceof DuplicateCompanyCandidatesError)
        return sendJson(response, 409, {
          error: { code: 'DUPLICATE_COMPANY_CANDIDATES', message: error.message },
          data: { candidates: error.candidates.map((item) => serialize(item)) },
        });
      return next(error);
    }
  });
  router.patch('/:companyId', async (request, response, next) => {
    if (!salesRoles.has(request.auth.role)) return denied(response);
    if (!/^[a-f\d]{24}$/iu.test(request.params.companyId)) return invalid(response);
    const parsed = updateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const company = await companiesRuntime.update({
        companyId: request.params.companyId,
        input: parsed.data,
        actor: request.auth,
      });
      if (!company)
        return sendJson(response, 404, {
          error: { code: 'NOT_FOUND', message: 'Company not found.' },
        });
      return sendJson(response, 200, { data: { company: serialize(company) } });
    } catch (error) {
      if (error instanceof TypeError) return invalid(response);
      if (error instanceof CompanyVersionConflictError)
        return sendJson(response, 409, {
          error: { code: 'VERSION_CONFLICT', message: error.message },
        });
      if (error instanceof CompanyLifecycleConflictError)
        return sendJson(response, 409, {
          error: { code: 'INVALID_LIFECYCLE_STATE', message: error.message },
        });
      if (error instanceof DuplicateCompanyCandidatesError)
        return sendJson(response, 409, {
          error: { code: 'DUPLICATE_COMPANY_CANDIDATES', message: error.message },
          data: { candidates: error.candidates.map((item) => serialize(item)) },
        });
      return next(error);
    }
  });
  router.patch('/:companyId/assignment', async (request, response, next) => {
    if (!['Admin', 'Sales Manager'].includes(request.auth.role)) return denied(response);
    if (!/^[a-f\d]{24}$/iu.test(request.params.companyId)) return invalid(response);
    const parsed = assignmentSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const company = await companiesRuntime.reassign({
        companyId: request.params.companyId,
        ...parsed.data,
        actor: request.auth,
      });
      if (!company)
        return sendJson(response, 404, {
          error: { code: 'NOT_FOUND', message: 'Company not found.' },
        });
      return sendJson(response, 200, { data: { company: serialize(company) } });
    } catch (error) {
      if (error instanceof CompanyAssignmentError || error instanceof TypeError)
        return invalid(response);
      if (error instanceof CompanyVersionConflictError)
        return sendJson(response, 409, {
          error: { code: 'VERSION_CONFLICT', message: error.message },
        });
      return next(error);
    }
  });
  router.get('/:companyId/ownership-history', async (request, response, next) => {
    if (request.auth.role === 'Marketing Manager') return denied(response);
    if (!/^[a-f\d]{24}$/iu.test(request.params.companyId)) return invalid(response);
    const parsed = historyQuerySchema.safeParse(request.query);
    const page = Number(parsed.data?.page ?? 1);
    const limit = Number(parsed.data?.limit ?? 20);
    if (!parsed.success || page > 1_000_000 || limit > 100) return invalid(response);
    try {
      const result = await companiesRuntime.ownershipHistory({
        companyId: request.params.companyId,
        actor: request.auth,
        page,
        limit,
      });
      if (!result)
        return sendJson(response, 404, {
          error: { code: 'NOT_FOUND', message: 'Company not found.' },
        });
      return sendJson(response, 200, {
        data: { history: result.items },
        meta: { pagination: result.pagination },
      });
    } catch (error) {
      return next(error);
    }
  });
  router.get('/:companyId/lifecycle-history', async (request, response, next) => {
    if (request.auth.role === 'Marketing Manager') return denied(response);
    if (!/^[a-f\d]{24}$/iu.test(request.params.companyId)) return invalid(response);
    const parsed = historyQuerySchema.safeParse(request.query);
    const page = Number(parsed.data?.page ?? 1);
    const limit = Number(parsed.data?.limit ?? 20);
    if (!parsed.success || page > 1_000_000 || limit > 100) return invalid(response);
    try {
      const result = await companiesRuntime.lifecycleHistory({
        companyId: request.params.companyId,
        actor: request.auth,
        page,
        limit,
      });
      if (!result)
        return sendJson(response, 404, {
          error: { code: 'NOT_FOUND', message: 'Company not found.' },
        });
      return sendJson(response, 200, {
        data: { history: result.items },
        meta: { pagination: result.pagination },
      });
    } catch (error) {
      return next(error);
    }
  });
  router.get('/sales-representatives', async (request, response, next) => {
    if (!['Admin', 'Sales Manager'].includes(request.auth.role)) return denied(response);
    try {
      const representatives = await companiesRuntime.listSalesRepresentatives();
      return sendJson(response, 200, { data: { representatives } });
    } catch (error) {
      return next(error);
    }
  });
  for (const [path, operation] of [
    ['archive', 'archive'],
    ['reactivation', 'reactivate'],
  ]) {
    router.post(`/:companyId/${path}`, async (request, response, next) => {
      if (!['Admin', 'Sales Manager'].includes(request.auth.role)) return denied(response);
      if (!/^[a-f\d]{24}$/iu.test(request.params.companyId)) return invalid(response);
      const parsed = lifecycleSchema.safeParse(request.body ?? {});
      if (!parsed.success) return invalid(response);
      try {
        const company = await companiesRuntime[operation]({
          companyId: request.params.companyId,
          expectedRevision: parsed.data.expectedRevision,
          actor: request.auth,
        });
        if (!company)
          return sendJson(response, 404, {
            error: { code: 'NOT_FOUND', message: 'Company not found.' },
          });
        return sendJson(response, 200, { data: { company: serialize(company) } });
      } catch (error) {
        if (error instanceof CompanyVersionConflictError)
          return sendJson(response, 409, {
            error: { code: 'VERSION_CONFLICT', message: error.message },
          });
        if (error instanceof CompanyLifecycleConflictError)
          return sendJson(response, 409, {
            error: { code: 'INVALID_LIFECYCLE_STATE', message: error.message },
          });
        return next(error);
      }
    });
  }
  router.get('/', async (request, response, next) => {
    const parsed = listSchema.safeParse(request.query);
    if (
      !parsed.success ||
      Number(parsed.data?.limit ?? 20) > 100 ||
      Number(parsed.data?.page ?? 1) > 1_000_000
    )
      return invalid(response);
    if (
      parsed.data?.archiveStatus &&
      parsed.data.archiveStatus !== 'active' &&
      !['Admin', 'Sales Manager'].includes(request.auth.role)
    )
      return denied(response);
    if (parsed.data?.assignedRepId && !['Admin', 'Sales Manager'].includes(request.auth.role))
      return denied(response);
    try {
      const result = await companiesRuntime.list({ query: parsed.data, actor: request.auth });
      const marketing = request.auth.role === 'Marketing Manager';
      return sendJson(response, 200, {
        data: { companies: result.items.map((item) => serialize(item, marketing)) },
        meta: { pagination: result.pagination },
      });
    } catch (error) {
      return next(error);
    }
  });
  router.get('/:companyId', async (request, response, next) => {
    if (!/^[a-f\d]{24}$/iu.test(request.params.companyId)) return invalid(response);
    try {
      const company = await companiesRuntime.detail({
        companyId: request.params.companyId,
        actor: request.auth,
      });
      if (!company)
        return sendJson(response, 404, {
          error: { code: 'NOT_FOUND', message: 'Company not found.' },
        });
      return sendJson(response, 200, {
        data: { company: serialize(company, request.auth.role === 'Marketing Manager') },
      });
    } catch (error) {
      return next(error);
    }
  });
  return router;
}
