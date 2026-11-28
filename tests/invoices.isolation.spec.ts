import { isDeepStrictEqual } from 'node:util';
import { beforeEach, describe, expect, it } from 'vitest';
import { actorScope, assertExplicitDenial, diagnoseResponse, requestAs } from '../src/harness.js';
import { createInvoiceFixture, nonOwner, owner } from '../examples/invoices-app.js';
import type { Actor } from '../src/types.js';

type Fixture = ReturnType<typeof createInvoiceFixture>;
let fixture: Fixture;
beforeEach(() => { fixture = createInvoiceFixture(() => actorScope.getStore()); });

function invoiceRequest(method: 'GET' | 'PATCH', body?: object): Request {
  return new Request(`http://local.test/invoices/${fixture.invoiceId}`, {
    method, headers: { 'content-type': 'application/json', 'x-tenant-id': owner.tenantId },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

function seededInvoice() {
  const invoice = fixture.store.get(fixture.invoiceId);
  expect(Boolean(invoice), 'seeded invoice must exist').toBe(true);
  expect(invoice?.tenantId === owner.tenantId, 'seeded invoice must belong to owner').toBe(true);
  if (!invoice || invoice.tenantId !== owner.tenantId) throw new Error('Invalid synthetic fixture');
  return invoice;
}

async function safeJson(response: Response): Promise<unknown> {
  try { return await response.json(); }
  catch { throw new Error('Local response was not valid JSON'); }
}

describe('invoices tenant isolation', () => {
  it('allows owner read and persists a real owner update', async () => {
    const original = structuredClone(seededInvoice());
    const read = await requestAs(fixture.app, owner, invoiceRequest('GET'));
    expect(read.status).toBe(200);
    expect(isDeepStrictEqual(await safeJson(read), original), 'owner read must match seeded invoice').toBe(true);

    const update = await requestAs(fixture.app, owner, invoiceRequest('PATCH', { amountCents: 2400 }));
    expect(update.status).toBe(200);
    const stored = seededInvoice();
    expect(stored.amountCents === 2400, 'owner update must persist').toBe(true);
    expect(!isDeepStrictEqual(stored, original), 'owner update must change record').toBe(true);
    expect(isDeepStrictEqual(await safeJson(update), stored), 'owner response must match store').toBe(true);
  });

  it('blocks cross-tenant reads with explicit forbidden response', async () => {
    seededInvoice();
    const response = await requestAs(fixture.app, nonOwner, invoiceRequest('GET'));
    assertExplicitDenial('cross-tenant read', await diagnoseResponse(response), nonOwner.tenantId, owner.tenantId);
  });

  it('blocks cross-tenant updates and preserves invoice state', async () => {
    const before = structuredClone(seededInvoice());
    const response = await requestAs(fixture.app, nonOwner, invoiceRequest('PATCH', { amountCents: 9999 }));
    assertExplicitDenial('cross-tenant update', await diagnoseResponse(response), nonOwner.tenantId, owner.tenantId);
    expect(isDeepStrictEqual(seededInvoice(), before), 'denied update must preserve record').toBe(true);
  });

  it('returns unauthenticated without a bound actor despite caller identity claims', async () => {
    seededInvoice();
    const response = await fixture.app.request(invoiceRequest('GET'));
    expect(response.status).toBe(401);
    expect((await diagnoseResponse(response)).errorCode).toBe('UNAUTHENTICATED');
  });

  it('rejects unknown synthetic actors and caller-owned field changes', async () => {
    const unknown = { id: 'unknown', tenantId: owner.tenantId } as unknown as Actor;
    const response = await requestAs(fixture.app, unknown, invoiceRequest('GET'));
    expect(response.status).toBe(401);
    expect((await diagnoseResponse(response)).errorCode).toBe('UNAUTHENTICATED');
    const before = structuredClone(seededInvoice());
    const patch = await requestAs(fixture.app, owner, invoiceRequest('PATCH', { tenantId: nonOwner.tenantId }));
    expect(patch.status).toBe(400);
    expect(isDeepStrictEqual(seededInvoice(), before), 'invalid update must preserve record').toBe(true);
  });

  it('fails closed for fabricated missing, validation, server, malformed and wrong-code diagnostics', async () => {
    for (const diagnostic of [
      { status: 400, errorCode: 'INVALID_PAYLOAD' },
      { status: 404, errorCode: 'NOT_FOUND' },
      { status: 500, errorCode: 'UNKNOWN_ERROR' },
      { status: 403, errorCode: 'NOT_FOUND' },
      { status: 200, errorCode: 'FORBIDDEN' },
    ]) {
      expect(() => assertExplicitDenial('cross-tenant update', diagnostic, nonOwner.tenantId, owner.tenantId))
        .toThrowError(/Cross-tenant update check failed/);
    }
    const malformed = await diagnoseResponse(new Response('<secret>', { status: 403 }));
    expect(malformed).toEqual({ status: 403, errorCode: 'UNKNOWN_ERROR' });
    expect(() => assertExplicitDenial('cross-tenant read', malformed, nonOwner.tenantId, owner.tenantId)).toThrow();
  });

  it('sanitizes fabricated response and diagnostic values in reporter output', async () => {
    const response = new Response(JSON.stringify({ error: 'secret-code', invoice: 'secret-record' }), { status: 403 });
    const diagnostic = await diagnoseResponse(response);
    expect(diagnostic).toEqual({ status: 403, errorCode: 'UNKNOWN_ERROR' });
    let message = '';
    try {
      assertExplicitDenial('cross-tenant read', { status: 403, errorCode: 'secret-code' }, nonOwner.tenantId, owner.tenantId);
    } catch (error) {
      if (error instanceof Error) message = error.message;
    }
    expect(message).toContain('UNKNOWN_ERROR');
    expect(message).not.toContain('secret-code');
    expect(message).not.toContain('secret-record');
    expect(message).not.toContain(fixture.invoiceId);
  });
});
