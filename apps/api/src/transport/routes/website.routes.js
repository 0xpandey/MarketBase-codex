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
    proof: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
    type: z.enum(['Homepage', 'Product page', 'Pricing page', 'Brochure download']),
    consent: z.literal(true),
  })
  .strict();

function invalid(response) {
  return sendJson(response, 400, {
    error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' },
  });
}

export function createWebsiteRouter({
  activitiesRuntime,
  privacyRuntime,
  collectionEnabled = true,
}) {
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  const eventLimit = createPublicRateLimit({ limit: 120, windowMs: 60_000 });
  const consentLimit = createPublicRateLimit({ limit: 10, windowMs: 60 * 60 * 1000 });

  router.post('/consent', consentLimit, async (request, response, next) => {
    const parsed = z
      .object({
        action: z.enum(['grant', 'withdraw']),
        visitorId: z.string().uuid(),
        proof: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
      })
      .strict()
      .safeParse(request.body ?? {});
    if (!parsed.success) return invalid(response);
    if (parsed.data.action === 'grant' && !collectionEnabled)
      return sendJson(response, 503, {
        error: { code: 'COLLECTION_DISABLED', message: 'Website tracking consent is unavailable.' },
      });
    try {
      if (parsed.data.action === 'grant') {
        await activitiesRuntime.recordTrackingConsent({
          visitorId: parsed.data.visitorId,
          proof: parsed.data.proof,
        });
      } else {
        await privacyRuntime.withdrawTrackingConsent({
          visitorId: parsed.data.visitorId,
          proof: parsed.data.proof,
        });
      }
      return sendJson(response, 200, { data: { accepted: true } });
    } catch (error) {
      if (
        [
          'VisitorConsentRequiredError',
          'VisitorConsentConflictError',
          'PrivacyRequestError',
        ].includes(error?.name)
      )
        return invalid(response);
      return next(error);
    }
  });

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
