import { Router } from 'express';
import { z } from 'zod';
import {
  ActivityAccessDeniedError,
  ActivityLifecycleConflictError,
  ActivityValidationError,
  ActivityVersionConflictError,
} from '../../modules/activities/index.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { sendJson } from '../http/responses/sendJson.js';

const oid = z.string().regex(/^[a-f\d]{24}$/iu);
const types = ['Call', 'Meeting', 'Email', 'Note', 'Task'];
const statuses = ['Pending', 'Completed', 'Cancelled'];
const invalid = (res) =>
  sendJson(res, 400, { error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' } });
const failed = (res, status, code, message) => sendJson(res, status, { error: { code, message } });
const serialize = (activity) => {
  if (!activity) return activity;
  const value = activity.toObject?.() ?? activity;
  return {
    ...value,
    _id: String(value._id),
    companyId: String(value.companyId),
    contactId: value.contactId ? String(value.contactId) : null,
    leadId: value.leadId ? String(value.leadId) : null,
    responsibleUserId: String(value.responsibleUserId),
    createdById: String(value.createdById),
  };
};
const querySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().min(1).max(100).optional(),
    companyId: oid.optional(),
    contactId: oid.optional(),
    leadId: oid.optional(),
    type: z.enum(types).optional(),
    status: z.enum(statuses).optional(),
    bucket: z.enum(['upcoming', 'overdue', 'completed', 'cancelled']).optional(),
    sortBy: z.enum(['occurredAt', 'dueAt', 'createdAt']).default('occurredAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();
function handleError(error, res, next) {
  if (error instanceof ActivityVersionConflictError)
    return failed(res, 409, 'VERSION_CONFLICT', error.message);
  if (error instanceof ActivityLifecycleConflictError)
    return failed(res, 409, 'INVALID_TRANSITION', error.message);
  if (error instanceof ActivityAccessDeniedError)
    return failed(res, 403, 'FORBIDDEN', 'This action is not permitted.');
  if (error instanceof ActivityValidationError)
    return failed(res, 400, 'INVALID_REQUEST', error.message);
  return next(error);
}

export function createActivitiesRouter({ authRuntime, activitiesRuntime }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  const authenticate = createAccessTokenMiddleware({ auth: authRuntime.auth });
  router.get('/activities', authenticate, async (req, res, next) => {
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) return invalid(res);
    try {
      const result = await activitiesRuntime.list({ query: parsed.data, actor: req.auth });
      return sendJson(res, 200, {
        data: { activities: result.items.map(serialize) },
        meta: { pagination: result.pagination },
      });
    } catch (error) {
      return handleError(error, res, next);
    }
  });
  router.post('/activities', authenticate, async (req, res, next) => {
    const parsed = z
      .object({
        companyId: oid,
        contactId: oid.optional(),
        leadId: oid.optional(),
        responsibleUserId: oid.optional(),
        type: z.enum(types),
        title: z.string().trim().min(1).max(200),
        description: z.string().trim().max(5000).optional().default(''),
        dueAt: z.coerce.date().optional(),
        occurredAt: z.coerce.date().optional(),
      })
      .strict()
      .safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res);
    if (
      req.auth.role === 'Sales Representative' &&
      parsed.data.responsibleUserId &&
      String(parsed.data.responsibleUserId) !== String(req.auth.userId)
    )
      return failed(res, 403, 'FORBIDDEN', 'This action is not permitted.');
    try {
      const activity = await activitiesRuntime.create({ input: parsed.data, actor: req.auth });
      if (!activity) return failed(res, 404, 'NOT_FOUND', 'An associated record was not found.');
      return sendJson(res, 201, { data: { activity: serialize(activity) } });
    } catch (error) {
      return handleError(error, res, next);
    }
  });
  router.get('/activities/:activityId', authenticate, async (req, res, next) => {
    if (!oid.safeParse(req.params.activityId).success) return invalid(res);
    try {
      const activity = await activitiesRuntime.detail({
        activityId: req.params.activityId,
        actor: req.auth,
      });
      return activity
        ? sendJson(res, 200, { data: { activity: serialize(activity) } })
        : failed(res, 404, 'NOT_FOUND', 'Activity not found.');
    } catch (error) {
      return next(error);
    }
  });
  router.patch('/activities/:activityId', authenticate, async (req, res, next) => {
    if (!oid.safeParse(req.params.activityId).success) return invalid(res);
    const parsed = z
      .object({
        expectedRevision: z.number().int().min(1),
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().trim().max(5000).optional(),
        dueAt: z.coerce.date().nullable().optional(),
      })
      .strict()
      .refine((v) => Object.keys(v).length > 1)
      .safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res);
    try {
      const activity = await activitiesRuntime.update({
        activityId: req.params.activityId,
        input: parsed.data,
        actor: req.auth,
      });
      return activity
        ? sendJson(res, 200, { data: { activity: serialize(activity) } })
        : failed(res, 404, 'NOT_FOUND', 'Activity not found.');
    } catch (error) {
      return handleError(error, res, next);
    }
  });
  for (const [action, status] of [
    ['completion', 'Completed'],
    ['cancellation', 'Cancelled'],
  ]) {
    router.post(`/activities/:activityId/${action}`, authenticate, async (req, res, next) => {
      if (!oid.safeParse(req.params.activityId).success) return invalid(res);
      const parsed = z
        .object({ expectedRevision: z.number().int().min(1) })
        .strict()
        .safeParse(req.body ?? {});
      if (!parsed.success) return invalid(res);
      try {
        const activity = await activitiesRuntime.transition({
          activityId: req.params.activityId,
          expectedRevision: parsed.data.expectedRevision,
          status,
          actor: req.auth,
        });
        return activity
          ? sendJson(res, 200, { data: { activity: serialize(activity) } })
          : failed(res, 404, 'NOT_FOUND', 'Activity not found.');
      } catch (error) {
        return handleError(error, res, next);
      }
    });
  }
  const timeline = (recordType, paramName) => async (req, res, next) => {
    const parsedId = oid.safeParse(req.params[paramName]);
    const parsedQuery = querySchema
      .omit({ companyId: true, contactId: true, leadId: true })
      .safeParse(req.query);
    if (!parsedId.success || !parsedQuery.success) return invalid(res);
    try {
      const result = await activitiesRuntime.timeline({
        recordType,
        recordId: req.params[paramName],
        query: parsedQuery.data,
        actor: req.auth,
      });
      return result
        ? sendJson(res, 200, {
            data: { activities: result.items.map(serialize) },
            meta: { pagination: result.pagination },
          })
        : failed(res, 404, 'NOT_FOUND', 'Record not found.');
    } catch (error) {
      return handleError(error, res, next);
    }
  };
  router.get('/companies/:companyId/activities', authenticate, timeline('companies', 'companyId'));
  router.get('/contacts/:contactId/activities', authenticate, timeline('contacts', 'contactId'));
  router.get('/leads/:leadId/activities', authenticate, timeline('leads', 'leadId'));
  return router;
}
