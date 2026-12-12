import { Router } from 'express';
import { z } from 'zod';
import {
  TaskAccessDeniedError,
  TaskValidationError,
  TaskVersionConflictError,
} from '../../modules/tasks/index.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { sendJson } from '../http/responses/sendJson.js';

const oid = z.string().regex(/^[a-f\d]{24}$/iu);
const statuses = ['To Do', 'In Progress', 'Completed', 'Cancelled'];
const invalid = (res) =>
  sendJson(res, 400, { error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' } });
const failed = (res, status, code, message) => sendJson(res, status, { error: { code, message } });
const querySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(statuses).optional(),
    priority: z.enum(['Low', 'Medium', 'High']).optional(),
    assignedToId: oid.optional(),
    companyId: oid.optional(),
    leadId: oid.optional(),
    campaignId: oid.optional(),
    bucket: z.enum(['upcoming', 'overdue', 'completed', 'cancelled']).optional(),
    sortBy: z.enum(['dueAt', 'createdAt', 'priority']).default('dueAt'),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
  })
  .strict();
function handleError(error, res, next) {
  if (error instanceof TaskAccessDeniedError)
    return failed(res, 403, 'FORBIDDEN', 'This action is not permitted.');
  if (error instanceof TaskVersionConflictError)
    return failed(res, 409, 'VERSION_CONFLICT', error.message);
  if (error instanceof TaskValidationError)
    return failed(res, 400, 'INVALID_REQUEST', error.message);
  return next(error);
}

export function createTasksRouter({ authRuntime, tasksRuntime }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  const authenticate = createAccessTokenMiddleware({ auth: authRuntime.auth });
  router.get('/tasks', authenticate, async (req, res, next) => {
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) return invalid(res);
    try {
      const result = await tasksRuntime.list({ query: parsed.data, actor: req.auth });
      return sendJson(res, 200, {
        data: { tasks: result.items },
        meta: { pagination: result.pagination },
      });
    } catch (error) {
      return handleError(error, res, next);
    }
  });
  router.post('/tasks', authenticate, async (req, res, next) => {
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(200),
        description: z.string().trim().max(5000).optional().default(''),
        assignedToId: oid,
        dueAt: z.coerce.date(),
        priority: z.enum(['Low', 'Medium', 'High']).default('Medium'),
        companyId: oid.nullable().optional().default(null),
        leadId: oid.nullable().optional().default(null),
        campaignId: oid.nullable().optional().default(null),
      })
      .strict()
      .safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res);
    try {
      const task = await tasksRuntime.create({ input: parsed.data, actor: req.auth });
      return task
        ? sendJson(res, 201, { data: { task } })
        : failed(res, 404, 'NOT_FOUND', 'A referenced record was not found.');
    } catch (error) {
      return handleError(error, res, next);
    }
  });
  router.get('/tasks/:taskId', authenticate, async (req, res, next) => {
    if (!oid.safeParse(req.params.taskId).success) return invalid(res);
    try {
      const task = await tasksRuntime.detail({ taskId: req.params.taskId, actor: req.auth });
      return task
        ? sendJson(res, 200, { data: { task } })
        : failed(res, 404, 'NOT_FOUND', 'Task not found.');
    } catch (error) {
      return next(error);
    }
  });
  router.patch('/tasks/:taskId', authenticate, async (req, res, next) => {
    if (!oid.safeParse(req.params.taskId).success) return invalid(res);
    const parsed = z
      .object({
        expectedRevision: z.number().int().min(1),
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().trim().max(5000).optional(),
        assignedToId: oid.optional(),
        dueAt: z.coerce.date().optional(),
        priority: z.enum(['Low', 'Medium', 'High']).optional(),
        companyId: oid.nullable().optional(),
        leadId: oid.nullable().optional(),
        campaignId: oid.nullable().optional(),
      })
      .strict()
      .refine((value) => Object.keys(value).length > 1)
      .safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res);
    try {
      const task = await tasksRuntime.update({
        taskId: req.params.taskId,
        input: parsed.data,
        actor: req.auth,
      });
      return task
        ? sendJson(res, 200, { data: { task } })
        : failed(res, 404, 'NOT_FOUND', 'Task not found.');
    } catch (error) {
      return handleError(error, res, next);
    }
  });
  for (const [action, status] of [
    ['completion', 'Completed'],
    ['cancellation', 'Cancelled'],
  ]) {
    router.post(`/tasks/:taskId/${action}`, authenticate, async (req, res, next) => {
      if (!oid.safeParse(req.params.taskId).success) return invalid(res);
      const parsed = z
        .object({ expectedRevision: z.number().int().min(1) })
        .strict()
        .safeParse(req.body ?? {});
      if (!parsed.success) return invalid(res);
      try {
        const task = await tasksRuntime.transition({
          taskId: req.params.taskId,
          expectedRevision: parsed.data.expectedRevision,
          status,
          actor: req.auth,
        });
        return task
          ? sendJson(res, 200, { data: { task } })
          : failed(res, 404, 'NOT_FOUND', 'Task not found.');
      } catch (error) {
        return handleError(error, res, next);
      }
    });
  }
  router.post('/tasks/:taskId/status', authenticate, async (req, res, next) => {
    if (!oid.safeParse(req.params.taskId).success) return invalid(res);
    const parsed = z
      .object({
        expectedRevision: z.number().int().min(1),
        status: z.enum(['To Do', 'In Progress']),
      })
      .strict()
      .safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res);
    try {
      const task = await tasksRuntime.transition({
        taskId: req.params.taskId,
        expectedRevision: parsed.data.expectedRevision,
        status: parsed.data.status,
        actor: req.auth,
      });
      return task
        ? sendJson(res, 200, { data: { task } })
        : failed(res, 404, 'NOT_FOUND', 'Task not found.');
    } catch (error) {
      return handleError(error, res, next);
    }
  });
  return router;
}
