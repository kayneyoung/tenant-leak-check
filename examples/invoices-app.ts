import { Hono } from 'hono';
import type { Actor, Invoice } from '../src/types.js';

export const owner: Actor = Object.freeze({ id: 'alpha-owner', tenantId: 'tenant-alpha' });
export const nonOwner: Actor = Object.freeze({ id: 'beta-non-owner', tenantId: 'tenant-beta' });
const invoiceId = 'synthetic-invoice';

export function createInvoiceFixture(resolveActor: () => Actor | undefined) {
  const store = new Map<string, Invoice>();
  store.set(invoiceId, {
    id: invoiceId, tenantId: owner.tenantId, description: 'Synthetic draft',
    amountCents: 1200, status: 'draft',
  });
  const app = new Hono();

  // Resolver is injected by the local test. Incoming identity claims are ignored.
  function actor(): Actor | undefined {
    const value = resolveActor();
    if (value?.id === owner.id && value.tenantId === owner.tenantId) return owner;
    if (value?.id === nonOwner.id && value.tenantId === nonOwner.tenantId) return nonOwner;
    return undefined;
  }

  app.get('/invoices/:id', (c) => {
    const current = actor();
    if (!current) return c.json({ error: 'UNAUTHENTICATED' }, 401);
    const invoice = store.get(c.req.param('id'));
    if (!invoice) return c.json({ error: 'NOT_FOUND' }, 404);
    if (invoice.tenantId !== current.tenantId) return c.json({ error: 'FORBIDDEN' }, 403);
    return c.json(invoice, 200);
  });

  app.patch('/invoices/:id', async (c) => {
    const current = actor();
    if (!current) return c.json({ error: 'UNAUTHENTICATED' }, 401);
    const invoice = store.get(c.req.param('id'));
    if (!invoice) return c.json({ error: 'NOT_FOUND' }, 404);
    if (invoice.tenantId !== current.tenantId) return c.json({ error: 'FORBIDDEN' }, 403);

    let body: unknown;
    try { body = await c.req.json(); } catch { return c.json({ error: 'INVALID_PAYLOAD' }, 400); }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return c.json({ error: 'INVALID_PAYLOAD' }, 400);
    }
    const fields = body as Record<string, unknown>;
    const keys = Object.keys(fields);
    if (keys.length === 0 || keys.some((key) => !['description', 'amountCents', 'status'].includes(key)) ||
      (fields['description'] !== undefined &&
        (typeof fields['description'] !== 'string' || fields['description'].length < 1 || fields['description'].length > 200)) ||
      (fields['amountCents'] !== undefined &&
        (typeof fields['amountCents'] !== 'number' || !Number.isSafeInteger(fields['amountCents']) || fields['amountCents'] < 0)) ||
      (fields['status'] !== undefined && fields['status'] !== 'draft' && fields['status'] !== 'sent') ||
      keys.some((key) => fields[key] === undefined)) {
      return c.json({ error: 'INVALID_PAYLOAD' }, 400);
    }
    const updated: Invoice = { ...invoice };
    if (typeof fields['description'] === 'string') updated.description = fields['description'];
    if (typeof fields['amountCents'] === 'number') updated.amountCents = fields['amountCents'];
    if (fields['status'] === 'draft' || fields['status'] === 'sent') updated.status = fields['status'];
    store.set(invoice.id, updated);
    return c.json(updated, 200);
  });

  return { app, store, invoiceId };
}
