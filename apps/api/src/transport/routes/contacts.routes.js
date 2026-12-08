import { Router } from 'express';
import { z } from 'zod';
import { ContactVersionConflictError } from '../../modules/contacts/index.js';
import { createAccessTokenMiddleware } from '../http/middleware/accessToken.js';
import { sendJson } from '../http/responses/sendJson.js';
const id = z.string().regex(/^[a-f\d]{24}$/iu);
const profile = z
  .object({
    name: z.string().trim().min(1).max(200),
    email: z.string().trim().email().max(320),
    phone: z.string().trim().max(50).optional(),
    title: z.string().trim().max(100).optional(),
  })
  .strict();
const invalid = (res) =>
  sendJson(res, 400, { error: { code: 'INVALID_REQUEST', message: 'The request is invalid.' } });
const failed = (res, status, code, message) => sendJson(res, status, { error: { code, message } });
const serialize = (contact) => {
  if (!contact) return contact;
  const value = contact.toObject?.() ?? contact;
  const out = { ...value, _id: String(value._id), companyId: String(value.companyId) };
  delete out.normalizedEmail;
  return out;
};
export function createContactsRouter({ authRuntime, contactsRuntime }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  const authenticate = createAccessTokenMiddleware({ auth: authRuntime.auth });
  router.use('/companies/:companyId/contacts', authenticate);
  router.use('/contacts/:contactId', authenticate);
  router.get('/companies/:companyId/contacts', async (req, res, next) => {
    if (!id.safeParse(req.params.companyId).success) return invalid(res);
    const q = z
      .object({
        page: z.coerce.number().int().min(1).max(1000000).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
        search: z.string().trim().min(1).max(100).optional(),
        archiveStatus: z.enum(['active', 'archived', 'all']).default('active'),
        sortBy: z.enum(['name', 'email', 'createdAt']).default('name'),
        sortOrder: z.enum(['asc', 'desc']).default('asc'),
      })
      .strict()
      .safeParse(req.query);
    if (!q.success || (req.auth.role === 'Marketing Manager' && q.data.archiveStatus !== 'active'))
      return invalid(res);
    try {
      const result = await contactsRuntime.list({
        companyId: req.params.companyId,
        query: q.data,
        actor: req.auth,
      });
      if (!result) return failed(res, 404, 'NOT_FOUND', 'Company not found.');
      return sendJson(res, 200, {
        data: { contacts: result.items.map(serialize) },
        meta: { pagination: result.pagination },
      });
    } catch (e) {
      next(e);
    }
  });
  router.post('/companies/:companyId/contacts', async (req, res, next) => {
    if (req.auth.role === 'Marketing Manager')
      return failed(res, 403, 'FORBIDDEN', 'This action is not permitted.');
    if (!id.safeParse(req.params.companyId).success) return invalid(res);
    const parsed = profile.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res);
    try {
      const result = await contactsRuntime.create({
        companyId: req.params.companyId,
        input: parsed.data,
        actor: req.auth,
      });
      if (!result) return failed(res, 404, 'NOT_FOUND', 'Company not found.');
      if (result.duplicates)
        return sendJson(res, 409, {
          error: {
            code: 'DUPLICATE_CONTACT_CANDIDATES',
            message: 'Possible duplicate contacts were found.',
          },
          data: { candidates: result.duplicates.map(serialize) },
        });
      return sendJson(res, 201, { data: { contact: serialize(result.contact) } });
    } catch (e) {
      next(e);
    }
  });
  router.get('/contacts/:contactId', async (req, res, next) => {
    if (!id.safeParse(req.params.contactId).success) return invalid(res);
    try {
      const contact = await contactsRuntime.detail({
        contactId: req.params.contactId,
        actor: req.auth,
      });
      return contact
        ? sendJson(res, 200, { data: { contact: serialize(contact) } })
        : failed(res, 404, 'NOT_FOUND', 'Contact not found.');
    } catch (e) {
      next(e);
    }
  });
  router.patch('/contacts/:contactId', async (req, res, next) => {
    if (!id.safeParse(req.params.contactId).success) return invalid(res);
    const parsed = z
      .object({ expectedRevision: z.number().int().min(1), ...profile.shape })
      .partial()
      .strict()
      .refine((v) => Object.hasOwn(v, 'expectedRevision') && Object.keys(v).length > 1)
      .safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res);
    try {
      const result = await contactsRuntime.update({
        contactId: req.params.contactId,
        input: parsed.data,
        actor: req.auth,
      });
      if (!result) return failed(res, 404, 'NOT_FOUND', 'Contact not found.');
      if (result.duplicates)
        return sendJson(res, 409, {
          error: {
            code: 'DUPLICATE_CONTACT_CANDIDATES',
            message: 'Possible duplicate contacts were found.',
          },
          data: { candidates: result.duplicates.map(serialize) },
        });
      if (result.lifecycleConflict)
        return failed(res, 409, 'LIFECYCLE_CONFLICT', 'Reactivate the contact before editing.');
      return sendJson(res, 200, { data: { contact: serialize(result.contact) } });
    } catch (e) {
      if (e instanceof ContactVersionConflictError)
        return failed(res, 409, 'VERSION_CONFLICT', 'Contact has changed. Refresh and try again.');
      if (e instanceof TypeError) return failed(res, 400, 'INVALID_REQUEST', e.message);
      next(e);
    }
  });
  router.post('/contacts/:contactId/transfers', async (req, res, next) => {
    const parsed = z
      .object({
        companyId: id,
        expectedRevision: z.number().int().min(1),
        reason: z.string().trim().min(1).max(500),
      })
      .strict()
      .safeParse(req.body ?? {});
    if (!id.safeParse(req.params.contactId).success || !parsed.success) return invalid(res);
    try {
      const contact = await contactsRuntime.transfer({
        contactId: req.params.contactId,
        companyId: parsed.data.companyId,
        revision: parsed.data.expectedRevision,
        reason: parsed.data.reason,
        actor: req.auth,
      });
      return contact
        ? sendJson(res, 200, { data: { contact: serialize(contact) } })
        : failed(res, 404, 'NOT_FOUND', 'Contact not found.');
    } catch (e) {
      if (e instanceof ContactVersionConflictError)
        return failed(res, 409, 'VERSION_CONFLICT', 'Contact has changed. Refresh and try again.');
      if (e instanceof TypeError) return failed(res, 409, 'RELATIONSHIP_CONFLICT', e.message);
      next(e);
    }
  });
  for (const action of ['archive', 'reactivation'])
    router.post(`/contacts/:contactId/${action}`, async (req, res, next) => {
      const parsed = z
        .object({ expectedRevision: z.number().int().min(1) })
        .strict()
        .safeParse(req.body ?? {});
      if (!id.safeParse(req.params.contactId).success || !parsed.success) return invalid(res);
      try {
        const contact = await contactsRuntime.lifecycle({
          contactId: req.params.contactId,
          revision: parsed.data.expectedRevision,
          actor: req.auth,
          action: action === 'archive' ? 'archive' : 'reactivate',
        });
        return contact
          ? sendJson(res, 200, { data: { contact: serialize(contact) } })
          : failed(res, 404, 'NOT_FOUND', 'Contact not found.');
      } catch (e) {
        if (e instanceof ContactVersionConflictError)
          return failed(
            res,
            409,
            'VERSION_CONFLICT',
            'Contact has changed. Refresh and try again.',
          );
        if (e instanceof TypeError)
          return failed(res, 403, 'FORBIDDEN', 'This action is not permitted.');
        next(e);
      }
    });
  return router;
}
