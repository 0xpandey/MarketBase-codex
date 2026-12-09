import { Router } from 'express';
import { z } from 'zod';
import { WebsiteEventValidationError } from '../../modules/activities/index.js';
import { createPublicRateLimit } from '../http/middleware/publicRateLimit.js';
import { sendJson } from '../http/responses/sendJson.js';

const eventSchema = z
  .object({
    eventId: z.string().uuid(),
    visitorId: z.string().uuid(),
    sessionId: z.string().uuid(),
    type: z.enum(['Homepage', 'Product page', 'Pricing page', 'Brochure download']),
    consent: z.literal(true),
  })
  .strict();

function invalid(response) {
  return sendJson(response, 400, {
    error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' },
  });
}

export function createWebsiteRouter({ activitiesRuntime, collectionEnabled = true }) {
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  const eventLimit = createPublicRateLimit({ limit: 120, windowMs: 60_000 });

  router.post('/events', eventLimit, async (request, response, next) => {
    if (!collectionEnabled)
      return sendJson(response, 503, {
        error: { code: 'COLLECTION_DISABLED', message: 'Website event collection is unavailable.' },
      });
    const parsed = eventSchema.safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    try {
      const result = await activitiesRuntime.websiteEngagement.record({
        input: parsed.data,
        consent: parsed.data.consent,
      });
      return sendJson(response, result.duplicate ? 200 : 202, {
        data: { accepted: true, duplicate: result.duplicate },
      });
    } catch (error) {
      if (error instanceof WebsiteEventValidationError) return invalid(response);
      return next(error);
    }
  });

  return router;
}
