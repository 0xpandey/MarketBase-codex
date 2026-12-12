import { Router } from 'express';
import { z } from 'zod';
import {
  DemoEnquiryAccessError,
  DemoEnquiryConflictError,
} from '../../modules/demoEnquiries/index.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { createPublicRateLimit } from '../http/middleware/publicRateLimit.js';
import { sendJson } from '../http/responses/sendJson.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/iu);
const emailSchema = z.string().trim().min(3).max(320).email();
const submitSchema = z
  .object({
    submissionId: z.string().uuid(),
    name: z.string().trim().min(1).max(200),
    businessEmail: emailSchema,
    companyName: z.string().trim().min(1).max(200),
    phone: z.string().trim().max(50).optional(),
    message: z.string().trim().max(1000).optional(),
    trackingConsent: z.boolean().default(false),
    visitorId: z.string().uuid().optional(),
    sessionId: z.string().uuid().optional(),
    visitorProof: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/u)
      .optional(),
  })
  .strict()
  .refine((value) =>
    value.trackingConsent
      ? Boolean(value.visitorId && value.sessionId && value.visitorProof)
      : value.visitorId === undefined &&
        value.sessionId === undefined &&
        value.visitorProof === undefined,
  );
const associationSchema = z
  .object({
    expectedRevision: z.number().int().min(1),
    companyId: objectId,
    contactId: objectId.optional(),
    verificationNote: z.string().trim().min(1).max(500),
  })
  .strict();
const listSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

const invalid = (response) =>
  sendJson(response, 400, {
    error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' },
  });
const denied = (response) =>
  sendJson(response, 403, {
    error: { code: 'FORBIDDEN', message: 'This action is not permitted.' },
  });
const notFound = (response) =>
  sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Enquiry not found.' } });

function handleError(error, response, next) {
  if (error instanceof DemoEnquiryAccessError) return denied(response);
  if (error instanceof DemoEnquiryConflictError)
    return sendJson(response, 409, { error: { code: 'VERSION_CONFLICT', message: error.message } });
  return next(error);
}

export function createDemoEnquiriesRouter({
  authRuntime,
  demoEnquiriesRuntime,
  collectionEnabled = true,
}) {
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  const enquiryLimit = createPublicRateLimit({ limit: 5, windowMs: 60 * 60 * 1000 });

  router.post('/', enquiryLimit, async (request, response, next) => {
    if (!collectionEnabled)
      return sendJson(response, 503, {
        error: { code: 'COLLECTION_DISABLED', message: 'Demo enquiry collection is unavailable.' },
      });
    const parsed = submitSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const result = await demoEnquiriesRuntime.submit({ input: parsed.data });
      return sendJson(response, result.duplicate ? 200 : 202, {
        data: { accepted: true, duplicate: result.duplicate },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.use(createAccessTokenMiddleware({ auth: authRuntime.auth }));

  router.get('/', async (request, response, next) => {
    const parsed = listSchema.safeParse(request.query);
    if (!parsed.success) return invalid(response);
    try {
      const result = await demoEnquiriesRuntime.list({ ...parsed.data, actor: request.auth });
      return sendJson(response, 200, {
        data: { enquiries: result.items },
        meta: { pagination: result.pagination },
      });
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  router.get('/:enquiryId', async (request, response, next) => {
    if (!objectId.safeParse(request.params.enquiryId).success) return invalid(response);
    try {
      const enquiry = await demoEnquiriesRuntime.detail({
        enquiryId: request.params.enquiryId,
        actor: request.auth,
      });
      return enquiry ? sendJson(response, 200, { data: { enquiry } }) : notFound(response);
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  router.post('/:enquiryId/association', async (request, response, next) => {
    if (!objectId.safeParse(request.params.enquiryId).success) return invalid(response);
    const parsed = associationSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const enquiry = await demoEnquiriesRuntime.associate({
        enquiryId: request.params.enquiryId,
        input: parsed.data,
        actor: request.auth,
      });
      return enquiry ? sendJson(response, 200, { data: { enquiry } }) : notFound(response);
    } catch (error) {
      return handleError(error, response, next);
    }
  });

  return router;
}
