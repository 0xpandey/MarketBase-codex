import { Router } from 'express';
import { ActivityAccessDeniedError } from '../../modules/activities/index.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { sendJson } from '../http/responses/sendJson.js';

const objectId = /^[a-f\d]{24}$/iu;

export function createBuyingIntentRouter({ authRuntime, activitiesRuntime }) {
  const router = Router();
  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.use(createAccessTokenMiddleware({ auth: authRuntime.auth }));
  router.get('/:companyId/buying-intent', async (request, response, next) => {
    if (!objectId.test(request.params.companyId))
      return sendJson(response, 400, {
        error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' },
      });
    try {
      const intent = await activitiesRuntime.intentForCompany({
        companyId: request.params.companyId,
        actor: request.auth,
      });
      return intent
        ? sendJson(response, 200, { data: { intent } })
        : sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Company not found.' } });
    } catch (error) {
      if (error instanceof ActivityAccessDeniedError)
        return sendJson(response, 403, { error: { code: 'FORBIDDEN', message: error.message } });
      return next(error);
    }
  });
  return router;
}
