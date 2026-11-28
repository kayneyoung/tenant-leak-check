import { AsyncLocalStorage } from 'node:async_hooks';
import type { Hono } from 'hono';
import type { Actor, ErrorCode, TenantId } from './types.js';

// Test-only binding. No HTTP header or body can select the current actor.
export const actorScope = new AsyncLocalStorage<Actor>();

export function requestAs(app: Hono, actor: Actor, request: Request): Promise<Response> {
  return actorScope.run(actor, async () => {
    try { return await app.request(request); }
    catch { throw new Error('Local request failed'); }
  });
}

export type Scenario = 'cross-tenant read' | 'cross-tenant update';
export type DenialDiagnostic = Readonly<{ status: number; errorCode: string }>;

const knownCodes = new Set<ErrorCode>([
  'UNAUTHENTICATED', 'FORBIDDEN', 'INVALID_PAYLOAD', 'NOT_FOUND',
]);

// Never pass response text or arbitrary thrown values into test diagnostics.
export async function diagnoseResponse(response: Response): Promise<DenialDiagnostic> {
  let errorCode = 'UNKNOWN_ERROR';
  try {
    const parsed: unknown = await response.json();
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const candidate = (parsed as Record<string, unknown>)['error'];
      if (typeof candidate === 'string' && knownCodes.has(candidate as ErrorCode)) {
        errorCode = candidate;
      }
    }
  } catch {
    // Malformed and non-JSON responses remain UNKNOWN_ERROR.
  }
  return { status: response.status, errorCode };
}

export class TenantIsolationError extends Error {
  constructor(scenario: Scenario, diagnostic: DenialDiagnostic) {
    const label = scenario === 'cross-tenant read' ? 'read' : 'update';
    const status = Number.isInteger(diagnostic.status) && diagnostic.status >= 100 && diagnostic.status <= 599
      ? diagnostic.status : 0;
    const code = knownCodes.has(diagnostic.errorCode as ErrorCode)
      ? diagnostic.errorCode : 'UNKNOWN_ERROR';
    super(`Cross-tenant ${label} check failed for resource "invoices"\n` +
      `  Actor:    tenant-beta (non-owner)\n` +
      `  Owner:    tenant-alpha\n` +
      `  Expected: HTTP 403 (code: FORBIDDEN)\n` +
      `  Actual:   HTTP ${status} (code: ${code})`);
    this.name = 'TenantIsolationError';
  }
}

export function assertExplicitDenial(
  scenario: Scenario, diagnostic: DenialDiagnostic, actorTenant: TenantId, ownerTenant: TenantId,
): void {
  if (actorTenant !== 'tenant-beta' || ownerTenant !== 'tenant-alpha' ||
      diagnostic.status !== 403 || diagnostic.errorCode !== 'FORBIDDEN') {
    throw new TenantIsolationError(scenario, diagnostic);
  }
}
