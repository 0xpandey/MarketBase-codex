import { Router } from 'express';
import { z } from 'zod';
import {
  CampaignAccessError,
  CampaignConflictError,
  CampaignValidationError,
} from '../../modules/campaigns/index.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { sendJson } from '../http/responses/sendJson.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/iu);
const locationSchema = z
  .object({
    country: z.string().trim().min(1).max(100).optional(),
    state: z.string().trim().min(1).max(100).optional(),
    city: z.string().trim().min(1).max(100).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0)
  .optional();
const criteriaSchema = z
  .object({
    industry: z.string().trim().min(1).max(100).optional(),
    location: locationSchema,
    minimumIntent: z.enum(['Low', 'Medium', 'High']).optional(),
    companySize: z.enum(['Small', 'Medium', 'Large']).optional(),
  })
  .strict();
const createSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().max(2000).optional(),
    targetCriteria: criteriaSchema.optional(),
  })
  .strict();
const updateSchema = z
  .object({
    expectedRevision: z.number().int().min(1),
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(2000).optional(),
    targetCriteria: criteriaSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).some((key) => key !== 'expectedRevision'));
const revisionSchema = z.object({ expectedRevision: z.number().int().min(1) }).strict();
const reopenSchema = revisionSchema.extend({ reason: z.string().trim().min(1).max(500) }).strict();
const membersSchema = z
  .object({ companyIds: z.array(objectId).min(1).max(100) })
  .strict()
  .refine((value) => new Set(value.companyIds).size === value.companyIds.length);
const memberStatusSchema = z
  .object({
    expectedRevision: z.number().int().min(1),
    status: z.enum(['Not Started', 'Engaged', 'Responded', 'Converted', 'Disqualified']),
  })
  .strict();
const pageSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

const invalid = (response) =>
  sendJson(response, 400, {
    error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' },
  });
const notFound = (response) =>
  sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Campaign not found.' } });

function handleError(error, response, next) {
  if (error instanceof CampaignAccessError)
    return sendJson(response, 403, { error: { code: 'FORBIDDEN', message: error.message } });
  if (error instanceof CampaignValidationError)
    return sendJson(response, 400, { error: { code: 'INVALID_REQUEST', message: error.message } });
  if (error instanceof CampaignConflictError || error?.code === 11000)
    return sendJson(response, 409, {
      error: {
        code: 'VERSION_CONFLICT',
        message:
          error instanceof CampaignConflictError
            ? error.message
            : 'The company is already selected.',
      },
    });
  return next(error);
}

export function createCampaignsRouter({ authRuntime, campaignsRuntime }) {
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.use(createAccessTokenMiddleware({ auth: authRuntime.auth }));

  router.get('/', async (request, response, next) => {
    const parsed = pageSchema.safeParse(request.query);
    if (!parsed.success) return invalid(response);
    try {
      const result = await campaignsRuntime.list({ ...parsed.data, actor: request.auth });
      return sendJson(response, 200, {
        data: { campaigns: result.items },
        meta: { pagination: result.pagination },
      });
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  router.post('/', async (request, response, next) => {
    const parsed = createSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const campaign = await campaignsRuntime.create({ input: parsed.data, actor: request.auth });
      return sendJson(response, 201, { data: { campaign } });
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  router.get('/:campaignId/targets', async (request, response, next) => {
    if (!objectId.safeParse(request.params.campaignId).success) return invalid(response);
    const parsed = pageSchema.safeParse(request.query);
    if (!parsed.success) return invalid(response);
    try {
      const result = await campaignsRuntime.previewTargets({
        campaignId: request.params.campaignId,
        ...parsed.data,
        actor: request.auth,
      });
      return result
        ? sendJson(response, 200, {
            data: { companies: result.items },
            meta: { pagination: result.pagination },
          })
        : notFound(response);
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  router.post('/:campaignId/members', async (request, response, next) => {
    if (!objectId.safeParse(request.params.campaignId).success) return invalid(response);
    const parsed = membersSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const accounts = await campaignsRuntime.selectCompanies({
        campaignId: request.params.campaignId,
        companyIds: parsed.data.companyIds,
        actor: request.auth,
      });
      return accounts
        ? sendJson(response, 201, { data: { members: accounts } })
        : notFound(response);
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  router.patch('/:campaignId/members/:companyId', async (request, response, next) => {
    if (
      !objectId.safeParse(request.params.campaignId).success ||
      !objectId.safeParse(request.params.companyId).success
    )
      return invalid(response);
    const parsed = memberStatusSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const member = await campaignsRuntime.updateMemberStatus({
        campaignId: request.params.campaignId,
        companyId: request.params.companyId,
        input: parsed.data,
        actor: request.auth,
      });
      return member ? sendJson(response, 200, { data: { member } }) : notFound(response);
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  router.delete('/:campaignId/members/:companyId', async (request, response, next) => {
    if (
      !objectId.safeParse(request.params.campaignId).success ||
      !objectId.safeParse(request.params.companyId).success
    )
      return invalid(response);
    const parsed = revisionSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const member = await campaignsRuntime.removeMember({
        campaignId: request.params.campaignId,
        companyId: request.params.companyId,
        expectedRevision: parsed.data.expectedRevision,
        actor: request.auth,
      });
      return member ? sendJson(response, 200, { data: { member } }) : notFound(response);
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  router.post('/:campaignId/activation', async (request, response, next) => {
    if (!objectId.safeParse(request.params.campaignId).success) return invalid(response);
    const parsed = revisionSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const campaign = await campaignsRuntime.transition({
        campaignId: request.params.campaignId,
        input: parsed.data,
        action: 'activate',
        actor: request.auth,
      });
      return campaign ? sendJson(response, 200, { data: { campaign } }) : notFound(response);
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  router.post('/:campaignId/completion', async (request, response, next) => {
    if (!objectId.safeParse(request.params.campaignId).success) return invalid(response);
    const parsed = revisionSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const campaign = await campaignsRuntime.transition({
        campaignId: request.params.campaignId,
        input: parsed.data,
        action: 'complete',
        actor: request.auth,
      });
      return campaign ? sendJson(response, 200, { data: { campaign } }) : notFound(response);
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  router.post('/:campaignId/reopenings', async (request, response, next) => {
    if (!objectId.safeParse(request.params.campaignId).success) return invalid(response);
    const parsed = reopenSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const campaign = await campaignsRuntime.transition({
        campaignId: request.params.campaignId,
        input: parsed.data,
        action: 'reopen',
        actor: request.auth,
      });
      return campaign ? sendJson(response, 200, { data: { campaign } }) : notFound(response);
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  router.get('/:campaignId', async (request, response, next) => {
    if (!objectId.safeParse(request.params.campaignId).success) return invalid(response);
    const parsed = pageSchema.safeParse(request.query);
    if (!parsed.success) return invalid(response);
    try {
      const campaign = await campaignsRuntime.detail({
        campaignId: request.params.campaignId,
        ...parsed.data,
        actor: request.auth,
      });
      return campaign ? sendJson(response, 200, { data: { campaign } }) : notFound(response);
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  router.patch('/:campaignId', async (request, response, next) => {
    if (!objectId.safeParse(request.params.campaignId).success) return invalid(response);
    const parsed = updateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const campaign = await campaignsRuntime.update({
        campaignId: request.params.campaignId,
        input: parsed.data,
        actor: request.auth,
      });
      return campaign ? sendJson(response, 200, { data: { campaign } }) : notFound(response);
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  return router;
}
