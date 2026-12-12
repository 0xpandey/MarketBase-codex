import { Router } from 'express';
import { z } from 'zod';
import { DashboardAccessError } from '../../modules/analytics/index.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { sendJson } from '../http/responses/sendJson.js';

const rangeSchema = z
  .object({ from: z.coerce.date(), to: z.coerce.date() })
  .strict()
  .refine(
    ({ from, to }) => from < to && to.getTime() - from.getTime() <= 366 * 24 * 60 * 60 * 1000,
  );
function responseError(res, status, code, message) {
  return sendJson(res, status, { error: { code, message } });
}

export function createAnalyticsRouter({ authRuntime, analyticsRuntime }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  const authenticate = createAccessTokenMiddleware({ auth: authRuntime.auth });
  const handler = (method) => async (req, res, next) => {
    const parsed = rangeSchema.safeParse(req.query);
    if (!parsed.success)
      return responseError(
        res,
        400,
        'INVALID_REQUEST',
        'Provide a valid UTC date range no longer than 366 days.',
      );
    try {
      return sendJson(res, 200, {
        data: { [method]: await analyticsRuntime[method]({ actor: req.auth, ...parsed.data }) },
      });
    } catch (error) {
      if (error instanceof DashboardAccessError)
        return responseError(res, 403, 'FORBIDDEN', 'This action is not permitted.');
      return next(error);
    }
  };
  router.get('/dashboard', authenticate, handler('dashboard'));
  router.get('/reports', authenticate, handler('report'));
  return router;
}
