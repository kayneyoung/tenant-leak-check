# tenant-leak-check

**A lightweight TypeScript and Vitest starter kit for checking Hono tenant isolation in CI.**

`tenant-leak-check` v0.1.0 checks a declared owner versus non-owner access contract for one synthetic `invoices` resource. It makes in-process requests with Hono `app.request()`; it does not start a server or contact a target.

## What the kit checks

Each test gets a fresh fixture. The suite confirms that the synthetic invoice exists and belongs to `tenant-alpha`, then checks:

1. The owner can read and update it, and the update changes the store.
2. `tenant-beta` receives HTTP 403 with `FORBIDDEN` on read.
3. `tenant-beta` receives HTTP 403 with `FORBIDDEN` on update, and the stored record equals an independent `structuredClone` snapshot afterward.
4. Missing fixtures, HTTP 400/404/500, malformed responses, and wrong error codes fail the denial assertion.

The identity resolver is injected into the example app. Tests bind one of two fixed synthetic actors using `AsyncLocalStorage`; each request runs in the chosen actor scope. Headers and bodies never select identity. A request without a bound actor receives 401 `UNAUTHENTICATED`. This is a test adapter, not an authentication system.

## Quickstart

Requires Node.js 24+ and npm. From this directory:

```bash
npm ci
npm run typecheck
npm test
```

`.github/workflows/tenant-isolation.yml` provides a `workflow_dispatch` only GitHub Actions workflow with the same commands on Node 24. It must be triggered manually in a repository containing this kit. No remote Actions run is part of this local deliverable.

## Test matrix

| Case | Actor | Expected |
| --- | --- | --- |
| Owner GET and PATCH | `tenant-alpha` | 200 and a persisted, real change |
| Non-owner GET | `tenant-beta` | 403 `FORBIDDEN` |
| Non-owner PATCH | `tenant-beta` | 403 `FORBIDDEN`, unchanged store |
| Fabricated error diagnostics | `tenant-beta` | 400, 404, 500, malformed, and wrong-code results fail closed |
| No bound or unknown actor | none or unknown | 401 `UNAUTHENTICATED` |

The tests are in `tests/invoices.isolation.spec.ts`; the secured reference handlers and fixture are in `examples/invoices-app.ts`. The harness in `src/harness.ts` permits only fixed scenario labels and a finite error-code allowlist in denial diagnostics. It never includes invoice IDs, response bodies, record values, snapshots, diffs, or arbitrary thrown messages.

A fabricated failing diagnostic would report:

```text
TenantIsolationError: Cross-tenant update check failed for resource "invoices"
  Actor:    tenant-beta (non-owner)
  Owner:    tenant-alpha
  Expected: HTTP 403 (code: FORBIDDEN)
  Actual:   HTTP 500 (code: UNKNOWN_ERROR)
```

## Scope and limits

The passing suite verifies the included synthetic Hono invoice handlers only. To check your application, adapt the harness to your own Hono handlers, identity context, declared access matrix, and isolated synthetic store. The sample covers only invoice GET and PATCH. It does not establish production isolation, authentication security, database row-level security, IAM/OAuth correctness, other endpoints, or compliance.

## Multi-tenant isolation CI setup — $750 fixed-price pilot

The pilot covers one Hono resource, an owner versus non-owner read/update matrix agreed in writing, synthetic fixtures and a test adapter, and a reviewable GitHub Actions PR or git patch. Scope and handler signatures are confirmed before invoicing. This is an engineering implementation pilot, not a formal security audit, penetration test, SOC 2 attestation, or guarantee of production security.

For business inquiries, email [kayne@innerpathsanctuary.com](mailto:kayne@innerpathsanctuary.com) with your Hono stack and the resource you want covered.

## License

MIT
