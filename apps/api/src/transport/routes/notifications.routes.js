import { Router } from 'express';
import { z } from 'zod';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { sendJson } from '../http/responses/sendJson.js';

const oid = z.string().regex(/^[a-f\d]{24}$/iu);
const pageSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export function createNotificationsRouter({ authRuntime, notificationsRuntime }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  const authenticate = createAccessTokenMiddleware({ auth: authRuntime.auth });
  router.get('/notifications', authenticate, async (req, res, next) => {
    const parsed = pageSchema.safeParse(req.query);
    if (!parsed.success)
      return sendJson(res, 400, {
        error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' },
      });
    try {
      const result = await notificationsRuntime.list({ actor: req.auth, ...parsed.data });
      return sendJson(res, 200, {
        data: { notifications: result.items },
        meta: { pagination: result.pagination },
      });
    } catch (error) {
      return next(error);
    }
  });
  router.post('/notifications/:notificationId/read', authenticate, async (req, res, next) => {
    if (!oid.safeParse(req.params.notificationId).success)
      return sendJson(res, 400, {
        error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' },
      });
    try {
      const notification = await notificationsRuntime.markRead({
        notificationId: req.params.notificationId,
        actor: req.auth,
      });
      return notification
        ? sendJson(res, 200, { data: { notification } })
        : sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Notification not found.' } });
    } catch (error) {
      return next(error);
    }
  });
  return router;
}
