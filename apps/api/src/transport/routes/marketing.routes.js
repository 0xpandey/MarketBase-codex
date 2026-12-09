import { Router } from 'express';
import { z } from 'zod';
import { MarketingAccessError } from '../../modules/marketing/index.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { sendJson } from '../http/responses/sendJson.js';

const pageSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export function createMarketingRouter({ authRuntime, marketingRuntime }) {
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.use(createAccessTokenMiddleware({ auth: authRuntime.auth }));
  router.get('/overview', async (request, response, next) => {
    const parsed = pageSchema.safeParse(request.query);
    if (!parsed.success)
      return sendJson(response, 400, {
        error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' },
      });
    try {
      const overview = await marketingRuntime.overview({ ...parsed.data, actor: request.auth });
      return sendJson(response, 200, { data: { overview } });
    } catch (error) {
      if (error instanceof MarketingAccessError)
        return sendJson(response, 403, {
          error: { code: 'FORBIDDEN', message: error.message },
        });
      return next(error);
    }
  });
  return router;
}
