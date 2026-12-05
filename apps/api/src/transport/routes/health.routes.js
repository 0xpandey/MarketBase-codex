import { Router } from 'express';
import { sendJson } from '../http/responses/sendJson.js';

export function createHealthRouter({ databaseAdapter }) {
  const router = Router();
  router.get('/live', (_request, response) => sendJson(response, 200, { status: 'ok' }));
  router.get('/ready', (_request, response) => {
    const ready = databaseAdapter.isReady();
    return sendJson(response, ready ? 200 : 503, { status: ready ? 'ready' : 'not_ready' });
  });
  return router;
}
