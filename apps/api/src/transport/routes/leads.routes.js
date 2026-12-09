import { Router } from 'express';
import { z } from 'zod';
import { LeadVersionConflictError } from '../../modules/leads/index.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { sendJson } from '../http/responses/sendJson.js';
const oid = z.string().regex(/^[a-f\d]{24}$/iu);
const stages = ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Converted', 'Lost'];
const createBody = z
  .object({
    companyId: oid,
    primaryContactId: oid,
    source: z.string().trim().min(1).max(100),
    stage: z.enum(stages).optional(),
    estimatedValue: z
      .string()
      .regex(/^\d{1,34}(?:\.\d{1,34})?$/u)
      .optional(),
    expectedCloseDate: z.coerce.date().optional(),
  })
  .strict();
const error = (res, status, code, message) => sendJson(res, status, { error: { code, message } });
const invalid = (res) => error(res, 400, 'INVALID_REQUEST', 'The request is invalid.');
const serialize = (lead) => {
  if (!lead) return lead;
  const value = lead.toObject?.() ?? lead;
  return {
    ...value,
    _id: String(value._id),
    companyId: String(value.companyId),
    primaryContactId: String(value.primaryContactId),
    assignedRepId: String(value.assignedRepId),
    estimatedValue: value.estimatedValue?.toString?.() ?? value.estimatedValue,
  };
};
export function createLeadsRouter({ authRuntime, leadsRuntime }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.use(createAccessTokenMiddleware({ auth: authRuntime.auth }));
  router.get('/', async (req, res, next) => {
    const q = z
      .object({
        page: z.coerce.number().int().min(1).max(1000000).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
        search: z.string().trim().min(1).max(100).optional(),
        stage: z.enum(stages).optional(),
        companyId: oid.optional(),
        assignedRepId: oid.optional(),
        sortBy: z
          .enum(['createdAt', 'updatedAt', 'stage', 'expectedCloseDate'])
          .default('updatedAt'),
        sortOrder: z.enum(['asc', 'desc']).default('desc'),
      })
      .strict()
      .safeParse(req.query);
    if (!q.success) return invalid(res);
    try {
      const out = await leadsRuntime.list({ query: q.data, actor: req.auth });
      return sendJson(res, 200, {
        data: { leads: out.items.map(serialize) },
        meta: { pagination: out.pagination },
      });
    } catch (e) {
      if (e instanceof TypeError)
        return error(res, 403, 'FORBIDDEN', 'This action is not permitted.');
      next(e);
    }
  });
  router.post('/', async (req, res, next) => {
    const p = createBody.safeParse(req.body ?? {});
    if (!p.success) return invalid(res);
    try {
      const out = await leadsRuntime.create({ input: p.data, actor: req.auth });
      if (!out) return error(res, 404, 'NOT_FOUND', 'Company or Contact not found.');
      return sendJson(res, 201, {
        data: { lead: serialize(out.lead), possibleDuplicate: out.lead.duplicateReview },
      });
    } catch (e) {
      if (e instanceof TypeError)
        return error(res, 403, 'FORBIDDEN', 'This action is not permitted.');
      next(e);
    }
  });
  router.get('/:leadId', async (req, res, next) => {
    if (!oid.safeParse(req.params.leadId).success) return invalid(res);
    try {
      const lead = await leadsRuntime.detail({ leadId: req.params.leadId, actor: req.auth });
      return lead
        ? sendJson(res, 200, { data: { lead: serialize(lead) } })
        : error(res, 404, 'NOT_FOUND', 'Lead not found.');
    } catch (e) {
      next(e);
    }
  });
  router.patch('/:leadId', async (req, res, next) => {
    if (!oid.safeParse(req.params.leadId).success) return invalid(res);
    const p = z
      .object({
        expectedRevision: z.number().int().min(1),
        companyId: oid.optional(),
        primaryContactId: oid.optional(),
        source: z.string().trim().min(1).max(100).optional(),
        estimatedValue: z
          .string()
          .regex(/^\d{1,34}(?:\.\d{1,34})?$/u)
          .optional(),
        expectedCloseDate: z.coerce.date().optional(),
      })
      .strict()
      .refine((v) => Object.keys(v).length > 1)
      .safeParse(req.body ?? {});
    if (!p.success) return invalid(res);
    try {
      const lead = await leadsRuntime.update({
        leadId: req.params.leadId,
        input: p.data,
        actor: req.auth,
      });
      return lead
        ? sendJson(res, 200, { data: { lead: serialize(lead) } })
        : error(res, 404, 'NOT_FOUND', 'Lead not found.');
    } catch (e) {
      if (e instanceof LeadVersionConflictError)
        return error(res, 409, 'VERSION_CONFLICT', 'Lead has changed.');
      if (e instanceof TypeError) return error(res, 409, 'INVALID_TRANSITION', e.message);
      next(e);
    }
  });
  router.post('/:leadId/stage-transitions', async (req, res, next) => {
    if (!oid.safeParse(req.params.leadId).success) return invalid(res);
    const p = z
      .object({
        expectedRevision: z.number().int().min(1),
        stage: z.enum(stages),
        reason: z.string().trim().min(1).max(500),
      })
      .strict()
      .safeParse(req.body ?? {});
    if (!p.success) return invalid(res);
    try {
      const lead = await leadsRuntime.transition({
        leadId: req.params.leadId,
        ...p.data,
        actor: req.auth,
      });
      return lead
        ? sendJson(res, 200, { data: { lead: serialize(lead) } })
        : error(res, 404, 'NOT_FOUND', 'Lead not found.');
    } catch (e) {
      if (e instanceof LeadVersionConflictError)
        return error(res, 409, 'VERSION_CONFLICT', 'Lead has changed.');
      if (e instanceof TypeError) return error(res, 409, 'INVALID_TRANSITION', e.message);
      next(e);
    }
  });
  router.post('/:leadId/reassignments', async (req, res, next) => {
    if (!oid.safeParse(req.params.leadId).success) return invalid(res);
    const p = z
      .object({
        expectedRevision: z.number().int().min(1),
        assignedRepId: oid,
        reason: z.string().trim().min(1).max(500),
      })
      .strict()
      .safeParse(req.body ?? {});
    if (!p.success) return invalid(res);
    try {
      const lead = await leadsRuntime.reassign({
        leadId: req.params.leadId,
        ...p.data,
        actor: req.auth,
      });
      return lead
        ? sendJson(res, 200, { data: { lead: serialize(lead) } })
        : error(res, 404, 'NOT_FOUND', 'Lead not found.');
    } catch (e) {
      if (e instanceof LeadVersionConflictError)
        return error(res, 409, 'VERSION_CONFLICT', 'Lead has changed.');
      if (e instanceof TypeError)
        return error(res, 403, 'FORBIDDEN', 'This action is not permitted.');
      next(e);
    }
  });
  return router;
}
