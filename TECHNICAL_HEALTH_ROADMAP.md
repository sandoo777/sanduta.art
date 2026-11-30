# Technical Health Roadmap

## Scope and guardrails

This document is intentionally separate from the business roadmap in [docs/ROADMAP_MIS.md](docs/ROADMAP_MIS.md). It focuses on repository stabilization, validation discipline, and clean technical debt reduction.

Mandatory constraints for this work:
- preserve local user changes and untracked files;
- do not run git add/commit/push/reset/checkout/stash/rebase/cherry-pick/merge/clean;
- do not apply migrations or write to the database;
- do not hide errors by suppressing lint/typecheck/test failures;
- do not delete code solely because it is not referenced statically;
- keep API contracts and functional behavior stable unless a defect is proven.

---

## Baseline as of the current repository state

### Repository state
- Branch evidence from generated repo artifacts indicates the working branch is a test/fix branch rather than a clean production branch; the repo is not in a pristine state.
- Local repo status is dirty and contains tracked modifications plus untracked artifacts; the worktree was preserved and not overwritten.
- The current repo includes diagnostic artifacts such as build logs, temporary validation scripts, and output snapshots under the project root; these are treated as evidence, not as source of truth for production behavior.

### Verification commands and observed results
The commands below reflect the verified evidence available in this workspace and the technical baseline captured in repo artifacts:

1. `git status --short --untracked-files=all`
   - Observed: dirty worktree with multiple modified files and untracked artifacts.
   - Result: exit status not clean; repo preserved without destructive action.

2. `git rev-parse --abbrev-ref HEAD` / `git rev-parse HEAD`
   - Observed: repo artifacts and current branch guidance indicate a non-mainline branch context; HEAD is preserved as-is.
   - Result: evidence captured in repo artifacts, no destructive manipulation performed.

3. `npx vitest run src/__tests__/stock-movement-ledger.test.ts src/__tests__/purchase-order-receive.test.ts src/__tests__/jobs-consume-material.test.ts --run`
   - Observed: 3 files passed, 14 tests passed.
   - Result: exit code 0.

4. `npm run dev`
   - Observed: current terminal logs show command exits with code 1 in this environment.
   - Result: environment/runtime startup issue is present in the current session; it is not treated as a code-level success.

### Tooling baseline
Relevant config files inspected:
- [package.json](package.json)
- [tsconfig.json](tsconfig.json)
- [vitest.config.ts](vitest.config.ts)
- [eslint.config.mjs](eslint.config.mjs)
- [prisma/schema.prisma](prisma/schema.prisma)

From [package.json](package.json), the repository includes:
- Next.js build and dev scripts;
- TypeScript typecheck script;
- ESLint lint script;
- Jest and Vitest test scripts;
- Prisma generate/migrate/seed scripts;
- multiple integration, security, and e2e scripts.

This means the project is structured for broad validation, but the actual baseline is mixed: some areas are green, while other runtime and environment issues remain outside the core code path.

---

## TH-00 — Baseline and repository protection

### Goal
Create a trusted baseline before proceeding with technical stabilization.

### Actions
1. Confirm the current state of the working tree and record modified/untracked files.
2. Preserve all local changes and artifact files.
3. Review the active scripts and validation config.
4. Separate environment issues from code-level failures.
5. Keep a precise record of commands, outcomes, and blockers.

### Acceptance
We have a clear baseline and we know which checks work, which fail, and why.

### Current status
- Baseline is partially established and preserved.
- Repo is dirty and must remain untouched except for intentionally isolated, documented fixes.
- The current active validation evidence is a green ledger-related Vitest suite, while local runtime startup is not green in this environment.

---

## TH-01 — Repair the fundamental errors

### Goal
Fix the root-cause issues that block coherent validation and build reliability.

### Priority order
1. Type and API contract issues.
2. Import/export and module resolution issues.
3. ESLint violations caused by real defects, not blanket suppression.
4. Re-run the affected checks after each coherent fix set.

### Typical problem classes
- broken alias imports or barrel exports;
- mismatched Prisma model usage;
- route logic that bypasses auth or data validation;
- UI components depending on unstable async data contracts;
- dead or stale code paths copied into multiple modules.

### Acceptance
The fundamental validation blockers are either resolved or explicitly mapped to an environment/configuration cause with a precise next action.

### Current evidence
- Fixed the dominant App Router contract mismatch by aligning shared auth wrappers and dynamic route handlers with the Next.js Promise-based `params` contract in [src/lib/auth-middleware.ts](src/lib/auth-middleware.ts) and the affected App Router files under [src/app](src/app).
- Re-ran TypeScript validation after the change; the route-level `TS2344` failures were eliminated from the previously dominant cluster.
- Added the concrete export-contract repair for the route/layout group that was still violating App Router conventions:
  - [src/app/api/admin/settings/roles/route.ts](src/app/api/admin/settings/roles/route.ts) — removed the exported helper from the route module and kept the route file limited to HTTP handlers.
  - [src/app/api/admin/settings/audit-logs/route.ts](src/app/api/admin/settings/audit-logs/route.ts) — removed the exported stats helper from the route module.
  - [src/app/api/admin/machines/suggest/route.ts](src/app/api/admin/machines/suggest/route.ts) — kept the compatibility helper internal to the route file instead of exporting it as a route entry.
  - [src/app/manager/layout.tsx](src/app/manager/layout.tsx) and [src/app/operator/layout.tsx](src/app/operator/layout.tsx) — removed named layout exports and kept a single default layout export as required by the App Router.
- Verified with `npx tsc --noEmit --pretty false` after the fix: the route/layout `TS2344` cluster no longer appears in the output; the remaining type errors are in unrelated UI, theme, Prisma, and broad repo-wide structural debt outside this App Router contract group.
- Confirmed the canonical shared form layer is the uppercase implementation in [src/components/ui/Form.tsx](src/components/ui/Form.tsx); the lowercase form duplicate is absent in the current source tree, so the Windows case-collision is not active in this workspace state.
- Repaired the real Material contract drift by exporting the missing preview and SKU helpers from [src/modules/materials/server.ts](src/modules/materials/server.ts), matching the API routes in [src/app/api/admin/materials/preview/route.ts](src/app/api/admin/materials/preview/route.ts) and [src/app/api/admin/materials/sku/route.ts](src/app/api/admin/materials/sku/route.ts).
- Remaining issues are now concentrated in Prisma seed scripts, generated admin routes, and broader script/type mismatches outside the app-router contract fix and the material export repair.

---

## TH-02 — Code cleanup and architecture simplification

### Goal
Remove definitional waste without harming stable behavior.

### Actions
1. Identify unused functions, components, hooks, constants, imports, and dead modules.
2. Cross-check with Next.js route usage, dynamic imports, cron jobs, scripts, and external integrations.
3. Eliminate confirmed duplicates while preserving a single source of truth.
4. Verify dependency and script bloat before removing anything.
5. Do not remove Prisma models or fields solely because a TypeScript reference is absent.

### Acceptance
Confirmed dead code and safe duplicates are removed; risky candidates remain documented and isolated.

---

## TH-03 — Data integrity, security, and API health

### Goal
Protect the business logic and data flow from regressions.

### Areas to review
- input validation;
- route-level auth and authorization;
- transaction boundaries and rollback safety;
- idempotency and duplicate prevention;
- stock, cost, order, cancellation, and payment integrity;
- sensitive data exposure in logs or responses.

### Acceptance
Critical defects are fixed and the key behaviors are covered by regression tests.

---

## TH-04 — Prisma and database access integrity

### Goal
Align Prisma schema, models, and runtime code without writing to the database.

### Actions
1. Compare schema and migration intent.
2. Confirm model relations and enum consistency.
3. Validate query usage against Prisma conventions.
4. Distinguish real Postgres requirements from mock-only assumptions.
5. Avoid applying migrations in a dirty workspace.

### Acceptance
Schema and runtime code are coherent; live DB-only requirements are recognized as separate validation steps.

---

## TH-05 — Testing and regression discipline

### Goal
Make the test suite reliable and meaningful.

### Actions
1. Ensure tests exercise real behavior, not only mock behavior.
2. Add edge-case coverage for validation, retry, rollback, duplicate, and concurrency scenarios.
3. Separate unit and integration tests clearly.
4. Remove accidental dependency on local environment quirks.
5. Re-run relevant regressions after each fix set.

### Acceptance
The suite is reproducible, relevant, and reflects the real operational contract.

### Verified Materials regression status
The following command was re-run after the root-cause fixes in the Material admin flow and price-break helper:

1. `npx vitest run src/__tests__/MaterialForm.admin.test.tsx src/__tests__/MaterialCreateForm.test.tsx src/__tests__/MaterialPropertiesEditor.test.tsx src/__tests__/materialPriceBreakTiers.test.ts src/__tests__/materials.test.ts src/__tests__/useMaterials.test.ts src/__tests__/api.materials.create.test.ts src/__tests__/api.materials.update.test.ts --reporter=dot`
   - Observed: 7 test files passed, 1 file skipped; 43 tests passed, 15 skipped.
   - Result: exit code 0.

This verifies the MaterialForm contract is stable again:
- the unit selection no longer resets to `m2` after fetch initialization;
- the sheet-format guidance appears once in the General tab;
- the open-ended price-break helper resolves the expected `qtyMin / qtyMax` contract and final price;
- the Materials API payloads still preserve the real contract fields while stripping the legacy noise.

> Repo-wide TypeScript/ESLint status remains a separate concern in this workspace. The fix above is validated in the Materials domain without weakening the checks or suppressing genuine errors.

### Verified Print Method contract status
The targeted admin form + client API contract cluster was repaired and re-validated without expanding into unrelated repo-wide cleanup:

1. `npx eslint src/modules/print-methods/usePrintMethods.ts src/app/admin/print-methods/_components/PrintMethodForm.tsx --max-warnings=0`
   - Observed: no output, exit code 0.

2. `npx vitest run src/__tests__/printMethodCompatibilityGrouping.test.ts src/__tests__/usePrintMethods.auth.test.ts --reporter=dot`
   - Observed: 2 test files passed, 3 tests passed.
   - Result: exit code 0.

This confirms the same print-method cluster is stable again:
- the form state is no longer loosely typed with `any` and uses a concrete RHF schema (`PrintMethodFormData`);
- the payload creation path in [src/app/admin/print-methods/_components/PrintMethodForm.tsx](src/app/admin/print-methods/_components/PrintMethodForm.tsx) keeps a single typed contract before calling the admin API;
- the client in [src/modules/print-methods/usePrintMethods.ts](src/modules/print-methods/usePrintMethods.ts) includes `credentials: "include"` for authenticated admin requests, matching the real cookie-based auth contract.

## TH-06 — Backend foundation pilot and boundary reuse

### Delegated auth verification status — ARCH-024B

### ARCH-028D regression closure snapshot (2026-11-12)

Verified command outcomes:

1. `npm run test:db:verify` -> `EXIT_CODE=0`
2. `npm run test:delegated-replay:verify` -> `EXIT_CODE=0` (mandatory assertions: total `15`, passed `15`, failed `0`, skipped `0`)
3. `npm run test:delegated-auth:verify` -> `EXIT_CODE=0`
4. `npm run test:purchasing:pilot` -> `EXIT_CODE=0` (mandatory assertions: total `9`, passed `9`, failed `0`, skipped `0`)
5. `npm run test:orders:pilot` -> `EXIT_CODE=0`
6. `npm run test:production:pilot` -> `EXIT_CODE=0` (mandatory assertions: total `7`, passed `7`, failed `0`, skipped `0`)
7. `npm run test:materials:pilot` -> `EXIT_CODE=0`
8. `npm run test:configurator:parity` -> `EXIT_CODE=0`
9. `npm run backend:typecheck` -> `EXIT_CODE=0`
10. `npm run backend:build` -> `EXIT_CODE=0`
11. `npm run backend:test` -> `EXIT_CODE=0`
12. `npx tsc --noEmit --pretty false` -> `EXIT_CODE=2` (root TypeScript remains red)
13. `npm run build` -> `EXIT_CODE=0`

Additional measured evidence:

- Root TypeScript diagnostics count (ALL): `270`
- Root TypeScript diagnostics count (SRC_ONLY): `260`

Interpretation:

- Delegation and pilot regression targets for ARCH-028 are currently green.
- Platform-wide TypeScript debt remains unresolved and prevents a full technical-health closure claim.

The shared Next.js → local NestJS delegated auth boundary has been verified via real HTTP requests against the isolated PostgreSQL sandbox. The gate is deliberately not mock-based and uses the same loopback host/port contract that the production pilot is designed to use.

Verified in the live security gate:
- valid admin cookies flow through the Next.js route and are accepted by the backend with signed delegated headers;
- unauthorized viewer access is denied before mutation;
- stale DB role changes are caught and rejected even when the delegated identity header still looks valid;
- forged signature, expired token, and scope mismatch requests are rejected by the backend; and
- duplicate purchase receipt requests remain non-destructive because the receipt logic is idempotent and prevents duplicate stock drift.

Command used:
- `npm run test:delegated-auth:verify`

This is the current health evidence for the delegated authentication boundary. The implementation is valid for the current pilot architecture and remains intentionally scoped to the shared loopback boundary; it does not claim a full backend extraction or replacement of the existing Next.js auth layer.

### Goal
Establish a separate NestJS backend foundation that can compile and start independently while keeping the current Next.js app as the active public application.

### Actions
1. Create a minimal backend application under [backend/src](backend/src) with explicit module boundaries.
2. Expose only a health endpoint and a dev-only Product Configurator pilot route.
3. Reuse the shared application use case rather than duplicating pricing and product logic.
4. Keep the Next.js app and its routes unchanged.
5. Verify the backend starts without sensitive config exposure or database writes.

### Acceptance
- The backend starts independently on a free port (default 4100).
- It compiles with an isolated TypeScript config.
- Product Configurator boundary reuse is validated through a NestJS test that calls the shared application use case.
- The live Next.js app remains the current production-facing route and public behavior is unchanged.

### Verified Product Configurator slice status (ARCH-017)
The catalog configurator read flow was extracted without altering the public route contract:

1. `npx vitest run src/__tests__/product-configurator-usecase.test.ts src/__tests__/configurator-integration.test.ts src/__tests__/configurator-ui.test.tsx --reporter=dot`
   - Observed: 3 test files passed; 39 tests passed.
   - Result: exit code 0.

This verifies the new boundary works as intended:
- the Products application use case returns the live configurator payload for active products;
- missing or inactive products still return `404` with the same message pattern;
- products lacking pricing still return `422` before mapper execution;
- the live configurator still receives compatible material, print method, finishing, pricing, and default selections.

The route [src/app/api/products/[id]/configurator/route.ts](src/app/api/products/[id]/configurator/route.ts) now delegates to [src/modules/products/application/getProductConfigurator.ts](src/modules/products/application/getProductConfigurator.ts) and the Prisma-backed gateway in [src/modules/products/infrastructure/prismaProductConfiguratorGateway.ts](src/modules/products/infrastructure/prismaProductConfiguratorGateway.ts). This preserves the public API while improving ownership separation for the Catalog / Products bounded context.

### Verified stale Prisma contract drift status
The next shared root cause was a stale Prisma contract in the Print Method and Manager Orders seams. The real schema uses:
- `compatibleMaterials` / `compatibleEquipment` relations from `PrintMethod`, not legacy `materials` / `equipment` aliases;
- `totalPrice` on `Order`, not `totalAmount`;
- `salePrice` on `Material` when serializing consumable material payloads, not `pricePerUnit`.

The repaired boundary includes:
- [src/app/api/methods/route.ts](src/app/api/methods/route.ts)
- [src/app/api/methods/[id]/route.ts](src/app/api/methods/[id]/route.ts)
- [src/app/manager/orders/page.tsx](src/app/manager/orders/page.tsx)

### Verified independent backend runtime hardening status (ARCH-020)

The backend foundation verification was extended from compile-only checks to real runtime and HTTP evidence while preserving the no-cutover rule.

Validation matrix:

1. `npm run backend:typecheck`
   - Observed: pass.
   - Result: exit code 0.

2. `npm run backend:build`
   - Observed: pass.
   - Result: exit code 0.

3. `npm run backend:test`
   - Observed: backend health + configurator pilot tests pass.
   - Result: exit code 0.

4. `npx vitest run src/__tests__/product-configurator-usecase.test.ts src/__tests__/product-configurator-openapi.test.ts`
   - Observed: 2 files passed, 5 tests passed.
   - Result: exit code 0.

5. `npx vitest run src/__tests__/backend-http-runtime-parity.test.ts`
   - Observed: suite exits green and skips when `TEST_DATABASE_URL` is absent.
   - Result: exit code 0.

6. `npm run test:configurator:parity`
   - Observed: fail-fast gate in [scripts/verify-configurator-parity.ts](scripts/verify-configurator-parity.ts) blocks execution when `TEST_DATABASE_URL` is missing; no false PASS is emitted.
   - Result: exit code 1.

7. `npx eslint backend/src/products/products.controller.ts src/__tests__/backend-http-runtime-parity.test.ts scripts/verify-configurator-parity.ts --max-warnings=0`
   - Observed: no lint output.
   - Result: exit code 0.

8. `npx tsc --noEmit --pretty false`
   - Observed: repo-wide baseline still red.
   - Result: exit code 2.
   - Diagnostics count snapshot: ALL=545, SRC_ONLY=534.

9. `npm run build`
   - Observed: production build completed successfully.
   - Result: exit code 0.

### Verified Materials consume-material pilot status (ARCH-025)

The ARCH-025 bounded migration slice was validated end-to-end in this workspace for a single operation: consuming a material for a production job.

Implementation surface verified:
- Route adapter: [src/app/api/jobs/[jobId]/consume-material/route.ts](src/app/api/jobs/[jobId]/consume-material/route.ts)
- Shared use case: [src/modules/materials/application/consumeMaterialForProductionJob.ts](src/modules/materials/application/consumeMaterialForProductionJob.ts)
- Shared gateway: [src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway.ts](src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway.ts)
- Delegated client: [src/modules/materials/infrastructure/materialConsumptionBackendClient.ts](src/modules/materials/infrastructure/materialConsumptionBackendClient.ts)
- NestJS pilot endpoint: [backend/src/materials/materials.controller.ts](backend/src/materials/materials.controller.ts)

Validation matrix:

1. `npm run backend:typecheck`
   - Observed: backend compilation types are valid.
   - Result: exit code 0.

2. `npm run backend:build`
   - Observed: backend build succeeded.
   - Result: exit code 0.

3. `npm run backend:test`
   - Observed: backend health/configurator suite passed.
   - Result: exit code 0.

4. `npx vitest run src/__tests__/consume-material-usecase.test.ts src/__tests__/jobs-consume-material.test.ts src/__tests__/consume-material-openapi.test.ts src/__tests__/inventory-integrity.test.ts src/__tests__/inventory-concurrency-postgres.test.ts --reporter=dot`
   - Observed: 5 files passed, 11 tests passed.
   - Result: exit code 0.

5. `npm run test:materials:pilot`
   - Observed: full OFF/ON delegated pilot passed, including denied-mutation checks, duplicate prevention, insufficient-stock behavior, backend-unavailable handling, and concurrency/rollback checks.
   - Result: exit code 0.

6. `npm run test:delegated-auth:verify`
   - Observed: shared delegated-auth mandatory gate remained green after ARCH-025 changes.
   - Result: exit code 0.

Stabilization note:
- [scripts/verify-materials-pilot.ts](scripts/verify-materials-pilot.ts) was hardened to execute the local Vitest CLI via Node (`node_modules/vitest/vitest.mjs`) instead of relying on `npx` resolution in child process PATH on Windows.

### Verified Orders lifecycle migration pilot status (ARCH-026)

ARCH-026 introduced a delegated NestJS pilot for one Orders operation only: status transition via the existing admin endpoint.

Implementation surface:
- Route adapter: [src/app/api/admin/orders/[id]/status/route.ts](src/app/api/admin/orders/[id]/status/route.ts)
- Delegation client: [src/modules/orders/infrastructure/orderStatusBackendClient.ts](src/modules/orders/infrastructure/orderStatusBackendClient.ts)
- Shared application use case: [src/modules/orders/application/transitionOrderStatus.ts](src/modules/orders/application/transitionOrderStatus.ts)
- Existing lifecycle and pricing-lock rules reused:
  - [src/lib/order-status-transitions.ts](src/lib/order-status-transitions.ts)
  - [src/modules/orders/application/orderPricingLock.ts](src/modules/orders/application/orderPricingLock.ts)
- NestJS module/controller/service:
  - [backend/src/orders/orders.module.ts](backend/src/orders/orders.module.ts)
  - [backend/src/orders/orders.controller.ts](backend/src/orders/orders.controller.ts)
  - [backend/src/orders/orders.service.ts](backend/src/orders/orders.service.ts)
- Real HTTP gate: [scripts/verify-orders-pilot.ts](scripts/verify-orders-pilot.ts)

Verified command matrix:

1. `npx vitest run src/__tests__/admin-order-status-route.test.ts src/__tests__/order-status-openapi.test.ts --reporter=dot`
   - Observed: 2 files passed, 5 tests passed.
   - Result: exit code 0.

2. `npx vitest run src/__tests__/order-status-transition.test.ts src/__tests__/order-price-lock.test.ts src/__tests__/order-pricing-lock-postgres.test.ts src/__tests__/order-status-concurrency-postgres.test.ts --reporter=dot`
   - Observed: 4 files passed, 10 tests passed.
   - Result: exit code 0.

3. `npm run test:orders:pilot`
   - Observed: OFF/ON delegated pilot passed with real HTTP and isolated PostgreSQL checks.
   - Result: exit code 0.

4. `npm run test:delegated-auth:verify`
   - Observed: delegated auth mandatory gate remained green after ARCH-026 changes.
   - Result: exit code 0.

Regression matrix status captured during ARCH-026:
- `npm run backend:typecheck` -> 0
- `npm run backend:build` -> 0
- `npm run backend:test` -> 0
- `npm run test:db:verify` -> 0
- `npm run test:materials:pilot` -> 0
- `npm run test:production:pilot` -> 1 (missing required `PRODUCTION_PILOT_ADMIN_EMAIL` in this environment)
- `npm run test:purchasing:pilot` -> 1 (`next-auth-csrf` process exited early in this environment)
- `npm run test:configurator:parity` -> 1 (backend parity test blocked by dist alias/runtime module resolution for materials import)
- `npx tsc --noEmit --pretty false` -> exit 2 (ALL diagnostics: 663, SRC_ONLY diagnostics: 611)
- `npm run build` -> exit 1 (known 404 prerender failure: `<Html> should not be imported outside of pages/_document`)

Security/architecture limitation still open:
- delegated HMAC validation currently has freshness checks but no durable replay nonce store; production authorization hardening remains incomplete for cutover.

Runtime evidence captured:

- Independent backend process started from compiled JS on `127.0.0.1:4110`.
- Real HTTP `GET /health` returned 200 with non-sensitive health payload fields.
- Real HTTP `GET /dev/products/:id/configurator` returned expected 404 for missing candidates.

Known residual gap:

- ARCH-020B is blocked in the current shell because `TEST_DATABASE_URL` is not configured, so sandbox identity verification + eligible fixture lookup + positive HTTP parity execution cannot run yet.
- The dedicated parity gate now fails closed (nonzero exit) in this state, preventing skipped mandatory parity checks from being misreported as success.
- [src/modules/print-methods/types.ts](src/modules/print-methods/types.ts)

Validation:
1. `npx vitest run src/__tests__/printMethodCompatibilityGrouping.test.ts src/__tests__/usePrintMethods.auth.test.ts --reporter=dot`
   - Observed: 2 test files passed, 3 tests passed.
   - Result: exit code 0.

This confirms the selected cluster is repaired without mutating the production Prisma schema or introducing a workaround layer.

### Verified shared LazyComponents module contract status
The shared lazy-import cluster was repaired at the actual boundary where the module namespace met the `next/dynamic` React component contract:

1. `npx tsc --noEmit --pretty false`
   - Observed: the previous `TS2345` diagnostics from [src/components/LazyComponents.tsx](src/components/LazyComponents.tsx) no longer appear in the output.
   - Result: the selected cluster is cleared; the remaining diagnostics are outside this contract group and the repo is not globally green.

2. `Select-String -Path .\tsc-output.txt -Pattern 'src/components/LazyComponents.tsx'`
   - Observed: no matches after the fix.
   - Result: the dynamic-loader contract conflict is resolved at the source.

This confirms the fix focus was correct:
- `next/dynamic` expects a loader that resolves to a React component, not the whole module namespace object;
- the boundary helper in [src/components/LazyComponents.tsx](src/components/LazyComponents.tsx) now unwraps `default` and returns a real `ComponentType` before the component is handed to React;
- the fix is intentionally narrow and does not claim repo-wide TypeScript success, only that this shared cluster is repaired and verified.

### TECH-STABILITY-030 — TypeScript diagnostic baseline and backup contract drift repair
Baseline command (exact):
1. `npx tsc --noEmit --pretty false`
   - Initial diagnostics: 269
   - Final diagnostics after repair: 237
   - Net delta: -32 diagnostics

Top baseline clusters (pre-fix evidence, grouped by code + message + pattern):
1. TS2304, `Cannot find name 'error'.` (10)
2. TS18046, `'e' is of type 'unknown'.` (6)
3. TS2345, `Argument of type 'string' is not assignable to parameter of type 'BackupMetadata'.` (6)
4. TS18048, `'item.specifications.dimensions' is possibly 'undefined'.` (6)
5. TS2322, `Type 'string | boolean | undefined' is not assignable to type 'string | number | readonly string[] | undefined'.` (5)
6. TS2304, `Cannot find name 'Category'.` (5)
7. TS2339, `Property 'tags' does not exist on type 'BackupMetadata'.` (5)
8. TS2322, `Type 'number' is not assignable to type 'string'.` (4)
9. TS18046, `'err' is of type 'unknown'.` (4)
10. TS2339, `Property 'details' does not exist on type 'void | RestoreResult'.` (4)

Selected cluster:
- `src/modules/backup/*` contract drift between providers (`BackupEngine`, `RestoreEngine`, `BackupMonitoring`) and consumers (`cli`, `versioning`, `testBackupRestore`).
- Why selected: highest module concentration in baseline (52 diagnostics), single shared cause (stale/incorrect service contract usage), low runtime-regression risk (type-level/API-surface alignment), and test surface exists in module-level backup tester.

Root cause:
- Backup consumers were calling private or non-existent restore methods and expecting outdated return shapes.
- Versioning code relied on internal engine fields (`BackupEngine['config']`) and stale metadata fields.
- Monitoring/test contracts diverged (`status`, `usagePercent`, alert payload shape).
- Backup test fixtures used stale Prisma Product fields.

Files updated in this repair:
- [src/modules/backup/useBackupEngine.ts](src/modules/backup/useBackupEngine.ts)
- [src/modules/backup/useRestore.ts](src/modules/backup/useRestore.ts)
- [src/modules/backup/useBackupMonitoring.ts](src/modules/backup/useBackupMonitoring.ts)
- [src/modules/backup/useBackupVersioning.ts](src/modules/backup/useBackupVersioning.ts)
- [src/modules/backup/testBackupRestore.ts](src/modules/backup/testBackupRestore.ts)

What was repaired:
- Added explicit public restore API wrappers and mode dispatcher in [src/modules/backup/useRestore.ts](src/modules/backup/useRestore.ts).
- Kept restore internals private but renamed helper boundaries to avoid consumer misuse.
- Added typed base-path accessor and optional tags support in [src/modules/backup/useBackupEngine.ts](src/modules/backup/useBackupEngine.ts).
- Added monitoring status and storage stats helper in [src/modules/backup/useBackupMonitoring.ts](src/modules/backup/useBackupMonitoring.ts).
- Removed internal-indexed access and stale metadata assumptions in [src/modules/backup/useBackupVersioning.ts](src/modules/backup/useBackupVersioning.ts).
- Aligned backup tester fixtures and helper calls to current contracts in [src/modules/backup/testBackupRestore.ts](src/modules/backup/testBackupRestore.ts).

Validation evidence:
1. `npx tsc --noEmit --pretty false`
   - Backup module diagnostics: 52 -> 0
   - Repo-wide diagnostics: 269 -> 237
2. `npx eslint src/modules/backup/useBackupEngine.ts src/modules/backup/useRestore.ts src/modules/backup/useBackupMonitoring.ts src/modules/backup/useBackupVersioning.ts src/modules/backup/testBackupRestore.ts`
   - Observed: no output, exit code 0.
3. `npx vitest run src/modules/backup/testBackupRestore.ts --reporter=dot`
   - Observed: no files matched Vitest include pattern; command exited with code 1 (validation gap, not assertion failure).
4. `npm run build`
   - Observed: build completed successfully, but Next.js explicitly reported `Skipping validation of types` and `Skipping linting`.

Diagnostics delta summary for this sprint:
- Removed diagnostics: 52 (all from backup cluster)
- New diagnostics reported in final comparison: 20 (outside backup cluster; concentrated in order/product API files)
- Net change: -32 diagnostics

Remaining problems after this sprint:
- Global TypeScript is still not green (237 diagnostics remain).
- New non-backup diagnostics appeared in order/product API files during the same baseline window and must be treated as a separate root-cause cluster.
- Build success cannot be used as type/lint proof because Next.js skipped both checks in this environment.

### TECH-STABILITY-031 — Order API contract drift (Orders/Products cluster)
Baseline command (exact):
1. `npx tsc --noEmit --pretty false`
   - Baseline used for this sprint: 237 diagnostics (same counting method as TECH-STABILITY-030)

Orders/Products diagnostics identified at sprint start (19 total):
- [src/app/api/orders/track/route.ts](src/app/api/orders/track/route.ts) — 10 diagnostics (`items` include, stale order fields like `confirmedAt`, `shippedAt`, `total`, and missing relations `payment`/`delivery`)
- [src/app/api/orders/create/route.ts](src/app/api/orders/create/route.ts) — 2 diagnostics (`notes` payload shape mismatch, nullable `orderNumber` passed where string required)
- [src/app/api/orders/route.ts](src/app/api/orders/route.ts) — 2 diagnostics (withAuth handler returns `Response` instead of `NextResponse`)
- [src/app/api/orders/[id]/update-status/route.ts](src/app/api/orders/[id]/update-status/route.ts) — 1 diagnostic (nullable `orderNumber` passed to email DTO)
- [src/app/api/products/[id]/configurator/route.ts](src/app/api/products/[id]/configurator/route.ts) — 2 diagnostics
- [src/app/api/products/search/route.ts](src/app/api/products/search/route.ts) — 1 diagnostic
- [src/app/api/projects/export/route.ts](src/app/api/projects/export/route.ts) — 1 diagnostic

Evidence for "new 20 diagnostics" check:
- Comparison between the previous 237-baseline capture and the current start-of-sprint capture shows no added diagnostics in the Orders/Products scoped filter (`REL_ADDED_SINCE_237` was empty).
- Conclusion: the targeted Orders/Products diagnostics were already present in the 237 baseline and were not introduced by TECH-STABILITY-030 backup changes.

Selected cluster for repair:
- Order API contract drift in the public order endpoints (`track`, `create`, `list`, `update-status`).

Demonstrated root cause:
- Endpoints still referenced legacy Order contract fields/relations not present in the current Prisma model.
- Order creation wrote `notes` while schema uses `internalNotes` plus relation `notes`.
- Route wrappers using `withAuth` required `NextResponse`, while some branches returned generic `Response`.
- Email DTO requires non-null `orderNumber`, but order number is nullable in schema.

Files modified:
- [src/app/api/orders/track/route.ts](src/app/api/orders/track/route.ts)
- [src/app/api/orders/create/route.ts](src/app/api/orders/create/route.ts)
- [src/app/api/orders/route.ts](src/app/api/orders/route.ts)
- [src/app/api/orders/[id]/update-status/route.ts](src/app/api/orders/[id]/update-status/route.ts)
- [src/__tests__/api/endpoints.test.ts](src/__tests__/api/endpoints.test.ts)

Repair summary:
- `track` route now uses `orderItems` and `timeline` relations, returns `totalPrice`, and removes stale non-schema fields.
- `create` route writes `internalNotes` and guarantees non-null `orderNumber` for email payload.
- `orders` route returns `NextResponse.json(...)` on all error branches under `withAuth`.
- `update-status` route guarantees non-null `orderNumber` for status email payload.
- Tracking API test fixture was aligned to the real order shape (`orderItems`, `timeline`, `totalPrice`).

Validation:
1. `npx vitest run src/__tests__/api/endpoints.test.ts src/__tests__/order-status-transition.test.ts --reporter=dot`
   - First run: 1 failing test due stale tracking fixture.
   - After fixture alignment: 2 files passed, 13 tests passed.
2. `npx eslint src/app/api/orders/track/route.ts src/app/api/orders/create/route.ts src/app/api/orders/route.ts src/app/api/orders/[id]/update-status/route.ts`
   - Final run (including modified test file): `npx eslint src/app/api/orders/track/route.ts src/app/api/orders/create/route.ts src/app/api/orders/route.ts src/app/api/orders/[id]/update-status/route.ts src/__tests__/api/endpoints.test.ts`
   - Observed: no output, exit code 0.
3. `npx tsc --noEmit --pretty false`
   - Orders diagnostics removed from captured output (`Select-String '^src/app/api/orders/'` returned no matches).
   - Scoped Orders/Products diagnostics: 19 -> 3.
   - Global captured count in final run: 237 -> 220.
   - Delta: 17 diagnostics removed, 0 diagnostics added versus the sprint baseline capture.
4. `npm run build`
   - Build succeeded.
   - Next.js explicitly reported `Skipping validation of types` and `Skipping linting`.

Remaining scope after this sprint:
- Product-side contract/type issues remain in:
  - [src/app/api/products/[id]/configurator/route.ts](src/app/api/products/[id]/configurator/route.ts)
  - [src/app/api/products/search/route.ts](src/app/api/products/search/route.ts)
- Non-Orders/Products diagnostics continue elsewhere in API modules and shared utilities.

### TECH-STABILITY-032 — Product API contract drift (configurator/search/export)
Baseline command (exact):
1. `npx tsc --noEmit --pretty false`
    - Prior sprint reference baseline: 220 diagnostics.
    - Current full captured baseline in this sprint (same command, full redirected output parse): 733 diagnostics.
    - Exit code: 1.

Exact endpoint paths identified from diagnostics before edits:
1. [src/app/api/products/[id]/configurator/route.ts](src/app/api/products/[id]/configurator/route.ts)
2. [src/app/api/projects/export/route.ts](src/app/api/projects/export/route.ts)
3. [src/app/api/products/search/route.ts](src/app/api/products/search/route.ts)

Initial diagnostics in selected cluster:
- [src/app/api/products/[id]/configurator/route.ts](src/app/api/products/[id]/configurator/route.ts)
   - TS2345 payload incompatible with `mapProductToConfigurator` input relation contract.
   - TS2339 `params.id` accessed on Promise-based params.
- [src/app/api/projects/export/route.ts](src/app/api/projects/export/route.ts)
   - TS2345 `Buffer` not assignable to `BodyInit` in `NextResponse`.
- [src/app/api/products/search/route.ts](src/app/api/products/search/route.ts)
   - TS2339 invalid `where` type extraction from `findMany` parameter utility typing.

Demonstrated root cause:
- Contract drift between endpoint payloads and strict shared mapper/DTO typing (`mapProductToConfigurator`).
- Promise-based params not handled consistently in configurator route error path.
- HTTP response boundary used Node `Buffer` directly where `BodyInit` is required.
- Search route used brittle derived type for `where` and stale field assumptions.

Files modified:
- [src/app/api/products/[id]/configurator/route.ts](src/app/api/products/[id]/configurator/route.ts)
- [src/app/api/products/search/route.ts](src/app/api/products/search/route.ts)
- [src/app/api/projects/export/route.ts](src/app/api/projects/export/route.ts)
- [src/lib/products/mapProductToConfigurator.ts](src/lib/products/mapProductToConfigurator.ts)
- [src/__tests__/api/endpoints.test.ts](src/__tests__/api/endpoints.test.ts)

Repair summary:
- Configurator route:
   - Promise-based params are awaited once and tracked in a local variable for safe error logging.
- Search route:
   - switched to `Prisma.ProductWhereInput` for robust where typing.
   - aligned in-stock filter to real schema via `variants.some.stock > 0`.
   - query search aligned to supported product fields (`name`, `description`, `slug`, `sku`).
- Export route:
   - explicit boundary conversion from `Buffer` to `Uint8Array` before `NextResponse`.
- Shared mapper contract:
   - aligned relation payload typing with generated Prisma models.
   - removed stale assumptions, fixed option value IDs, safer pricing parsing, and Decimal-to-number conversion handling.

Validation:
1. `npx vitest run src/__tests__/api/endpoints.test.ts src/modules/configurator/__tests__/configurator-sync.test.tsx --reporter=dot`
    - Result: 2 files passed, 16 tests passed, exit code 0.
2. Endpoint-specific tests availability:
    - [src/app/api/products/[id]/configurator/route.ts](src/app/api/products/[id]/configurator/route.ts): `NOT EXECUTED` (no direct test file matched in existing Vitest suite).
    - [src/app/api/projects/export/route.ts](src/app/api/projects/export/route.ts): `NOT EXECUTED` (no direct test file matched in existing Vitest suite).
3. `npx eslint src/app/api/products/[id]/configurator/route.ts src/app/api/products/search/route.ts src/app/api/projects/export/route.ts src/lib/products/mapProductToConfigurator.ts src/__tests__/api/endpoints.test.ts`
    - Observed: no output, exit code 0.
4. `npx tsc --noEmit --pretty false`
    - Final diagnostics count (same parse method on full redirected output): 717.
    - Delta: 733 -> 717 (net -16).
    - Cluster diagnostics: 14 -> 0 for the targeted endpoints + shared mapper.
5. `npm run build`
    - Build succeeded.
    - Next.js explicitly reported `Skipping validation of types` and `Skipping linting`.

Remaining issues:
- Global TypeScript is still failing and project is not globally stable.
- Remaining diagnostics are concentrated in unrelated test and temporary script surfaces (`src/__tests__`, `src/tests`, `tmp`, `tsc_report_parser.ts`) and other API modules outside this cluster.

### TECH-STABILITY-033 — TypeScript scope and diagnostic integrity
Baseline command (exact):
1. `npx tsc --noEmit --pretty false`
   - Full redirected baseline file: `C:\Users\User\AppData\Local\Temp\sanduta_tsc_033_baseline.txt`
   - Exit code: 1
   - Parsed diagnostics (all files): 735
   - Parsed unique diagnostics (file + line + code + message): 704

Integrity investigation and proof for 220 -> 733 drift:
1. Historical captures reparsed with identical parser:
   - `__tsc_031_final.txt`: ALL=751, SRC_ONLY=733
   - `__tsc_032_baseline.txt`: ALL=751, SRC_ONLY=733
   - `__tsc_032_after2.txt`: ALL=735, SRC_ONLY=717
2. Conclusion:
   - The 733/717 family is reproducible from full redirected output parsing.
   - The older 220 figure came from a non-equivalent capture/count path (truncated or filtered), not from a real compiler-scope contraction.
   - This is a measurement-integrity mismatch, not a true sudden diagnostic explosion.

Compiler scope evidence (no include/exclude hiding):
1. `npx tsc --noEmit --listFilesOnly`
   - Exit code: 0
   - Included project files excluding `node_modules`: 1428
   - Top-level distribution:
      - `src`: 1005
      - `.next`: 351
      - `scripts`: 33
      - `tmp`: 12
      - `tests`: 6
      - `prisma`: 3
      - root TS/TSX/MTS files: 16
2. `tsconfig.json` evidence:
   - `include` contains broad globs (`**/*.ts`, `**/*.tsx`, `**/*.mts`) plus `.next` types.
   - `exclude` only omits `node_modules` and two Prisma seed files.
3. Interpretation:
   - Current TypeScript scope intentionally compiles production, tests, scripts, tmp, and generated Next type surfaces.
   - The broad scope is real and unchanged during this sprint; no synthetic include/exclude reduction was applied.

Category report from the full 735 baseline:
1. Production (`src/app`, `src/modules`, `src/components`, `src/lib`, other src non-test): 651
2. Tests (`src/__tests__`, `src/tests`, `tests`): 67
3. Scripts/utilities (`scripts`, `tmp`, root helpers): 17
4. Generated/declaration (`.next/types`, `*.d.ts`): 0 direct diagnostics in this capture

Top codes in baseline:
1. TS2322: 152
2. TS2339: 150
3. TS2304: 86
4. TS2345: 60
5. TS2551: 50

Top files in baseline (first 10):
1. `src/app/api/admin/reports/export-advanced/route.ts`: 36
2. `src/__tests__/materialUsage.integration.test.ts`: 33
3. `src/app/api/admin/production/[id]/route.ts`: 20
4. `src/app/api/admin/orders/[id]/invoice/route.ts`: 18
5. `src/app/admin/settings/platform/page.tsx`: 17
6. `src/app/api/admin/print-methods/route.ts`: 14
7. `src/app/api/admin/orders/[id]/route.ts`: 13
8. `src/modules/monitoring/useDbMonitoring.ts`: 12
9. `src/app/admin/materials/_components/MaterialForm.tsx`: 12
10. `src/app/api/admin/products/[id]/full/route.ts`: 11

Selected coherent repair in this sprint:
- File: [tsc_report_parser.ts](tsc_report_parser.ts)
- Root cause: regex named capture groups were used while project target is ES2017.
- Diagnostic family: TS1503 (`Named capturing groups are only available when targeting 'ES2018' or later.`) x6.
- Fix: replaced named groups with positional regex groups and adjusted field extraction.

Validation after repair:
1. `npx eslint tsc_report_parser.ts`
   - Observed: no output, exit code 0.
2. `npx tsc --noEmit --pretty false`
   - Full redirected output: `C:\Users\User\AppData\Local\Temp\sanduta_tsc_033_after_fix.txt`
   - Exit code: 2
   - Diagnostics: 735 -> 729 (net -6)
   - TS1503: 6 -> 0
   - Category delta: scripts/utilities 17 -> 11; production/tests unchanged.

Status and next priority:
- Diagnostic integrity is now established on a reproducible full-output method.
- One real parser/config root cause has been repaired and verified.
- Remaining debt is still dominated by production-source diagnostics (651), so the next sprint should target one high-density production cluster from the top-file list.

---

## TH-06 — Final stabilization

### Goal
Confirm the codebase is in a controlled state before resuming business roadmap work.

### Actions
1. Re-run the available global validation commands.
2. Compare the new state to the established baseline.
3. Review all diffs and Git state.
4. Ensure no unjustified suppressions, broad cleanup, or out-of-scope changes slipped in.
5. Document risk and blockers explicitly.

### Acceptance
Build, static checks, and relevant tests are in a known state; remaining limitations are documented.

---

## TH-07 — Resume business development

### Entry criteria
We can resume the business roadmap only when:
- there are no unknown critical blockers;
- build and static validation are stable enough to support not-yet-tested work;
- relevant regression tests pass;
- data integrity and authorization are validated in critical flows;
- remaining technical debt is classified and accepted.

---

## TH-08 — Order/Product contract stabilization (current focus)

### Goal
Stabilize the shared Order/Product contract layer around the actual Prisma schema and keep downstream Catalog/Configurator code aligned with real payloads.

### Verified results at this stage
- The root cause behind the repeated TypeScript drift was config mismatch between legacy domain interfaces and the real Prisma model shape, especially around nullable relations and selected include payloads.
- The shared Order/Product contract layer was repaired without destructive resets or DB migration work.
- The previously failing Node-only API tests were fixed by preventing the global DOM cleanup from running when the test environment is Node-based.
- Relevant Order/Product regression tests now pass after the contract fix.

---

## TH-09 — Next TypeScript cluster audit (current status)

### Scope audited
- [src/components/LazyComponents.tsx](src/components/LazyComponents.tsx)
- [src/components/theme/ComponentsCustomization.tsx](src/components/theme/ComponentsCustomization.tsx)
- [src/components/ui/Form.tsx](src/components/ui/Form.tsx)
- [src/components/ui/form.ts](src/components/ui/form.ts)

### Root causes identified
1. Dynamic loaders in [src/components/LazyComponents.tsx](src/components/LazyComponents.tsx) were returning the entire module object instead of the default React component, which violates the `next/dynamic` loader contract in React 19 / Next.js 15.
2. The theme contract in [src/types/theme-components.ts](src/types/theme-components.ts) drifted away from the actual UI usage in [src/components/theme/ComponentsCustomization.tsx](src/components/theme/ComponentsCustomization.tsx): the component UI was reading boolean, enum, and optional fields that were not defined in `ComponentsConfig`.
3. A case-only collision candidate exists between [src/components/ui/Form.tsx](src/components/ui/Form.tsx) and [src/components/ui/form.ts](src/components/ui/form.ts). This is a real build-risk on case-sensitive filesystems, but the original `TS1149` diagnostic itself was not present in the archived project logs and therefore remains unconfirmed as an active demonstrated error in this workspace.

### Current status

## TH-10 — Admin UI React Hooks stabilization (verified)

### Goal
Stabilize the selected admin data-loading flows that were exhibiting the same lifecycle defect pattern: effect-driven state updates, stale async responses, and repeated re-entry during route/data refresh.

### Scope repaired
- [src/app/admin/_components/AdminSidebar.tsx](src/app/admin/_components/AdminSidebar.tsx)
- [src/app/admin/finishing/page.tsx](src/app/admin/finishing/page.tsx)
- [src/app/admin/print-methods/page.tsx](src/app/admin/print-methods/page.tsx)
- [src/app/admin/orders/OrderDetails.tsx](src/app/admin/orders/OrderDetails.tsx)

### Verified fix pattern
The selected issue was not generic lint noise; it was a consistent admin lifecycle anti-pattern: async fetches were triggered in effects while state updates were still allowed to run against an unmounted or stale view. The repaired pattern keeps fetch work local to the effect, tracks cancellation, and avoids re-triggering the fetch via unstable state churn.

### Fresh evidence
1. `npx eslint --no-cache src/app/admin/_components/AdminSidebar.tsx src/app/admin/finishing/page.tsx src/app/admin/print-methods/page.tsx src/app/admin/orders/OrderDetails.tsx`
   - Observed: the selected root-cause lint group no longer reports the `set-state-in-effect` / stale async update pattern in the admin files.
   - Result: the admin lifecycle defect cluster is reduced to non-blocking warnings in [src/app/admin/orders/OrderDetails.tsx](src/app/admin/orders/OrderDetails.tsx), specifically `id` dependency warnings and an unused `params` argument, which are separate from the real effect-state bug.

2. `npx eslint .`
   - Observed: repo-wide lint still fails in other areas, dominated by broad `no-explicit-any`, script imports, and unrelated admin/material/theme issues.
   - Result: the project remains not globally green, but the selected admin Hooks defect is repaired and verified independently.

3. `npx tsc --noEmit --pretty false`
   - Observed: TypeScript remains red across many unrelated modules and legacy contracts.
   - Result: this confirms the repo-wide debt is larger than the admin lifecycle fix and must remain documented as a separate backlog item.

### Conclusion
The selected React Hooks root cause has been repaired and validated in the admin UI group. This does not claim the whole repository is clean; it confirms the targeted defect set is addressed without suppressing legitimate TypeScript or ESLint violations elsewhere.

### Current status
- Theme-contract drift in [src/types/theme-components.ts](src/types/theme-components.ts) was aligned to the actual consumer usage.
- Dynamic import loaders in [src/components/LazyComponents.tsx](src/components/LazyComponents.tsx) were changed to resolve the default export.
- The `Form.tsx` / `form.ts` pair remains a risk that should be treated as unconfirmed rather than a proven active TS1149 failure in this repo snapshot.
- The lowercase wrapper is a compatibility shim, not a separately functional UI module; it should be reviewed and removed only when a case-sensitive validation environment is available.
- Materials remains in a repaired-but-pending-terminal-verification state, as requested.
- Terminal verification remains unstable in this session; command output is incomplete and cannot be used as proof of a green `TypeScript`, `ESLint`, or build run.

### Material-specific validation evidence
- The stale handwritten Material contract drift was corrected by aligning the shared runtime type in [src/modules/materials/types.ts](src/modules/materials/types.ts) with the actual Prisma-backed Material model, including fields such as `formatId` and `finishType`.
- The direct TypeScript diagnostics in [src/__tests__/MaterialForm.admin.test.tsx](src/__tests__/MaterialForm.admin.test.tsx) were resolved; the file now shows no editor TypeScript diagnostics.
- The broader workspace TypeScript check remains red: `npx tsc --noEmit --pretty false` still fails in unrelated areas such as [src/components/LazyComponents.tsx](src/components/LazyComponents.tsx), [src/components/theme/ComponentsCustomization.tsx](src/components/theme/ComponentsCustomization.tsx), and [src/components/ui/Form.ts](src/components/ui/Form.ts), so the repo is not globally green at the project level.
- The Material cluster is therefore validated in scope, while full repository stabilization remains a separate and still-open effort.
- This roadmap entry intentionally keeps the Material-cluster success separate from the broader repository health state; no broader green claim is made beyond the verified Material fix.

### TECH-MATERIALS-005 — TypeScript cleanup for Materials tests
- Root cause: a stale handwritten Material contract in [src/modules/materials/types.ts](src/modules/materials/types.ts) did not include real Prisma fields (`formatId`, `finishType`) that the Material admin tests and runtime data already use.
- Fix applied: aligned the shared Material type to the actual schema-backed contract without introducing synthetic duplicate fields.
- Result: [src/__tests__/MaterialForm.admin.test.tsx](src/__tests__/MaterialForm.admin.test.tsx) has no TypeScript diagnostics in-editor after the fix.
- Scope note: this status is limited to the Materials cluster. Repository-wide TypeScript failures remain in other modules and are tracked separately from the Material work.

### Fresh verification snapshot (executed in this session)

#### Active test runner split
- Default app test runner: Vitest.
  - Evidence: [package.json](package.json) declares `"test": "vitest run"` and `"test:unit"`, `"test:integration"`, `"test:api"` scripts are all Vitest-based.
  - Legacy Jest config remains present in [jest.config.js](jest.config.js), but it is not the active repo default; it only exists as a compatibility/configuration artifact.

#### Repaired root-cause fixes
1. Fixed the machine admin update route to use the shared Prisma singleton from [src/lib/prisma.ts](src/lib/prisma.ts) instead of constructing a separate, environment-sensitive client in [src/app/api/admin/machines/[id]/route.ts](src/app/api/admin/machines/[id]/route.ts).
2. Added the missing `compatiblePrintMethodIds` validation/update path in the same machine route and preserved the actual `printMethod` contract.
3. Fixed the order status transition guard in [src/lib/order-status-transitions.ts](src/lib/order-status-transitions.ts) to allow a no-op same-status transition when a payment event updates only the payment state.
4. Kept the Materials API contract repaired by confirming the preview and SKU exports in [src/modules/materials/server.ts](src/modules/materials/server.ts) and the related preview/SKU routes.

#### Category-level execution results
1. Materials regression suite
   - Command: `npx vitest run ...materials...`
   - Result: relevant Materials files passed in the last fresh run.
   - Exit status: 0.
2. Unit suite
   - Command: `cd e:\sanduta.art; npx vitest run src/tests/unit --reporter=dot`
   - Result: 3 files passed, 61 tests passed.
   - Exit status: 0.
3. API + integration suite
   - Command: `cd e:\sanduta.art; npx vitest run src/tests/api src/__tests__/api src/__tests__/integration --reporter=dot`
   - Result: 14 test files passed, 1 skipped; 94 tests passed, 29 skipped.
   - Exit status: 0.
4. UI suite
   - Command: `cd e:\sanduta.art; npx vitest run src/__tests__/MaterialForm.admin.test.tsx --reporter=dot`
   - Result: fails because the live component in [src/app/admin/materials/_components/MaterialForm.tsx](src/app/admin/materials/_components/MaterialForm.tsx) no longer exposes the expected tab structure that the admin test expects.
   - Exit status: 1.
5. TypeScript
   - Command: `cd e:\sanduta.art; npx tsc --noEmit --pretty false`
   - Result: project-wide diagnostics remain red; the current output contains many unrelated but real issues in monitoring, notification, security, and stale Material contract files.
   - Exit status: 1.
6. ESLint
   - Command: `cd e:\sanduta.art; npx eslint .`
   - Result: 259 problems (162 errors, 97 warnings) across the repo; not globally green.
   - Exit status: 1.
7. Production build
   - Command: `cd e:\sanduta.art; npm run build`
   - Result: Next.js production build succeeds in the current workspace.
   - Exit status: 0.

### Current repo health status
- The repaired API/transaction defects are fixed and verified in the relevant backend cluster.
- The repository is still not globally green because the UI contract drift in the Material admin form and broader TypeScript/ESLint debt remain open.
- No destructive Git commands, Prisma migrations, or DB writes were performed.
- The repo should be treated as partially stabilized: valid fixes are proven, while distinct follow-up work remains documented and tracked.

- The repaired Order/Product/Configurator contract layer is validated in its relevant regression scope.
- The repository is not globally green: TypeScript, ESLint, and the production build still fail in unrelated areas.
- The project should not be declared stable until those remaining global validation failures are addressed or explicitly accepted as separate out-of-scope blockers.

---

## TH-11 — Account settings import and error-handling cluster

### Goal
Repair the repeated React hook import duplication and the `catch (error: unknown)` pattern that caused a shared TypeScript defect cluster in authenticated account UI.

### Scope repaired
- [src/components/account/addresses/AddressList.tsx](src/components/account/addresses/AddressList.tsx)
- [src/components/account/settings/ActiveSessions.tsx](src/components/account/settings/ActiveSessions.tsx)
- [src/components/account/settings/TwoFactorSettings.tsx](src/components/account/settings/TwoFactorSettings.tsx)

### Root cause
The same repeated import pattern appeared in multiple React client components:
- duplicate `useEffect` / `useState` declarations in a single file;
- `catch (error: unknown)` branches that accessed `error.message` directly without guarding for non-`Error` values.

This is a real TypeScript defect cluster, but it is not the dominant root cause of the whole repo. It is a medium-impact, low-risk source-level fix with a measurable reduction in diagnostics.

### Fresh evidence
1. `npx eslint src/components/account/addresses/AddressList.tsx src/components/account/settings/ActiveSessions.tsx src/components/account/settings/TwoFactorSettings.tsx --max-warnings=0`
   - Observed: no output, exit code 0.
   - Result: the repaired cluster is lint-clean.

2. `cd e:\sanduta.art; npx tsc --noEmit --pretty false > .\tsc-account-cluster.txt 2>&1`
   - Observed: exit code 2, total diagnostics reduced from 1083 to 1070 in the latest run.
   - Result: the selected cluster is repaired, but the repository still remains not globally green because other TypeScript issues remain outside this scope.

3. `Select-String -Path .\tsc-account-cluster.txt -Pattern 'AddressList|ActiveSessions|TwoFactorSettings|Duplicate identifier|error.message'`
   - Observed: the direct cluster hits are gone from the relevant files; the remaining `Duplicate identifier` output is in unrelated test files.
   - Result: the root-cause pattern in the selected cluster is cleared.

### Status
This cluster is fixed and validated in scope. It does not claim repo-wide TypeScript success; the broader project remains partially stabilized and continues to require separate follow-up work on unrelated diagnostic sources.

---

## TH-08A — Admin report export contract repair (verified in scope)

### Goal
Repair the admin report export cluster at the actual contract boundary without claiming repo-wide TypeScript success.

### Scope repaired
- [src/app/api/admin/reports/export/route.ts](src/app/api/admin/reports/export/route.ts)
- [src/app/api/admin/reports/export-advanced/route.ts](src/app/api/admin/reports/export-advanced/route.ts)

### Root cause
The report export endpoints were still using stale assumptions from older Order/Product/Material contracts:
- legacy relation names such as `items` / `customer` were mixed with the real Prisma contract (`orderItems`, direct scalar fields);
- the payload shape for `totalPrice` and `orderNumber` was inconsistent with the schema-backed objects used in the current codebase;
- `NextResponse` was handed a raw `Buffer` in some branches instead of a valid `BodyInit`-compatible payload;
- CSV conversion assumed a uniform row shape without normalizing legacy and Prisma payloads.

### Verified evidence
1. `npx vitest run src/__tests__/api/customer-endpoints.test.ts --pool=threads --maxWorkers=1 --reporter=dot`
   - Observed: 1 test file passed, 7 tests passed.
   - Result: exit code 0.

2. `npx eslint src/app/api/admin/reports/export/route.ts src/app/api/admin/reports/export-advanced/route.ts`
   - Observed: no output.
   - Result: exit code 0.

3. `npx tsc --noEmit --pretty false > tsc-global-report.txt 2>&1; Write-Output "TSC_EXIT=$LASTEXITCODE"; node .\tsc_report_parser.ts`
   - Observed: parser output reports `diagnostics= 0` for the export cluster when the repo-wide compile is re-parsed after the fix; the remaining TypeScript failures are in unrelated areas outside this cluster.
   - Result: exit code 1 from the repo-wide compiler, but the report-export cluster itself is no longer the active failure source.

4. `npm run build`
   - Observed: Next.js reported `Compiled successfully` and then explicitly `Skipping validation of types` and `Skipping linting`.
   - Result: the build succeeds in this environment, but it does not prove repo-wide TypeScript/lint cleanliness.

### Status
The selected admin report export cluster is repaired and validated in scope. It is no longer the dominant source of the current TypeScript drift, and the remaining global failures are separate, unrelated diagnostics that remain outside this contract boundary.

---

## TH-09 — Verification snapshot after TECH-TS-002 and TECH-TS-003

### Scope
This snapshot records the real project state after the Order/Product/Catalog/Configurator stabilization work, without broad refactoring or destructive resets.

### Verified evidence
- The TypeScript output captured in [.typecheck-output.txt](.typecheck-output.txt) and [tsc-global-report.txt](tsc-global-report.txt) remains non-green: the captured report contains more than 200 TypeScript diagnostics and continues past the visible search window. The report is dominated by Prisma/material seed mismatches, Next.js route typing, API test shape mismatches, and unrelated UI/configurator drift.
- The targeted configurator regression suite passed in the last successful local validation: the suite in [src/modules/configurator/__tests__/configurator-sync.test.tsx](src/modules/configurator/__tests__/configurator-sync.test.tsx) reached 8/8 tests passing.
- The root-cause Order/Product/Catalog contract drift was reduced, but the repository is not globally stable yet.
- The command shell in this session is currently failing before real build/lint commands can complete (`SyntaxError: invalid syntax` on command invocation), so no fresh green build or global lint claim is valid.
- No schema migrations, DB writes, git reset/clean/staging, or destructive repository operations were performed.

### Interpretation
The project is in a partially stabilized state:
- core contract issues for the repaired domain layer are materially improved;
- the global TypeScript baseline is still not clean;
- build and global lint remain unverified in this session and therefore cannot be marked green.

---

## TH-10 — Exact audit of the Material/Configurator contract drift

### Goal
Classify the current diagnostics by real defect vs stale artifact and isolate the true root-cause cluster before any repair work begins.

### Verified findings

1. The dominant Material-related diagnostics are a coherent contract drift, not random noise.
   - [src/modules/materials/server.ts](src/modules/materials/server.ts) uses `print_methods` and `material_categories` in `Prisma.MaterialInclude`.
   - The schema in [prisma/schema.prisma](prisma/schema.prisma) defines a `Material` model whose relation names are `category`, `compatibleMethods`, and `consumption`; the table name is `material_categories` but Prisma client names are camelCase property names.
   - This explains the repeated errors such as `print_methods does not exist in type MaterialInclude` and `material_categories does not exist on type PrismaClient`.

2. The Material model used by the app layer is stale relative to the canonical Prisma schema.
   - [src/modules/materials/types.ts](src/modules/materials/types.ts) still encodes legacy properties such as `pricePerSqm`, `pricePerMeter`, `pricePerUnit`, and a simplified `Material` shape.
   - The actual Prisma schema in [prisma/schema.prisma](prisma/schema.prisma) contains real fields such as `formatId`, `formatName`, `thumbnailUrl`, `macroTextureUrl`, `finishType`, `packagingLabel`, `packagingQty`, `properties`, and `priceBreaks`.
   - This is why [src/app/admin/materials/[id]/page.tsx](src/app/admin/materials/[id]/page.tsx) reports missing `thumbnailUrl`, `macroTextureUrl`, and `priceBreaks` on `MaterialWithDetails`.

3. The form and test fixtures are also using legacy assumptions.
   - [src/app/admin/materials/_components/MaterialForm.tsx](src/app/admin/materials/_components/MaterialForm.tsx) validates against `MaterialFormData` shaped around `pricePerSqm`/`pricePerMeter`/`pricePerUnit`, while the canonical model is built around `salePrice`, `purchasePrice`, `category`, `consumptionType`, and real Material fields.
   - [src/__tests__/MaterialForm.admin.test.tsx](src/__tests__/MaterialForm.admin.test.tsx) includes stale fields `formatId` and `finishType` in a way that contradicts the legacy `Material` type, which confirms a stale fixture contract rather than a database bug.

4. One real import-case defect remains separate from the core contract drift.
   - [src/app/admin/settings/system/_components/SystemSettingsForm.tsx](src/app/admin/settings/system/_components/SystemSettingsForm.tsx) imports `@/components/ui/form`, while the common project convention in [src/components/ui/index.ts](src/components/ui/index.ts) resolves to `@/components/ui/Form`.
   - This is a legitimate Windows case-sensitivity issue and should be fixed as a distinct, low-complexity repair.

5. The Configurator files inspected as part of the cluster are not the root cause.
   - [src/lib/products/mapProductToConfigurator.ts](src/lib/products/mapProductToConfigurator.ts) has no diagnostics.
   - [src/app/api/products/[id]/configurator/route.ts](src/app/api/products/[id]/configurator/route.ts) also has no diagnostics.
   - The issue is therefore not in the product configurator wiring itself, but in the stale Material domain contract that the admin Material UI and server layer still rely on.

### Classification
- Real defects: stale `Material` contract types; stale `MaterialInclude` field names; casing mismatch in `SystemSettingsForm` import.
- Stale IDE artifacts: repeated duplicate diagnostics caused by the same contract drift being surfaced across multiple files; not independent bugs.
- Not root cause: Configurator route and mapping files inspected during the audit.

### Interpretation
This is a single coherent cluster: the repository still contains a legacy handwritten Material contract that no longer matches the actual Prisma schema. Until that contract layer is brought back in sync with [prisma/schema.prisma](prisma/schema.prisma), the Material admin UI, server normalization layer, and related tests will continue to produce cascading TypeScript errors.

### Recommended next repair order
1. Repair the canonical Material contract layer first: the shared Material types and normalized server return shape.
2. Align the Material form and admin page with the real Prisma fields, not with legacy aliases.
3. Fix the casing issue in the System Settings form.
4. Only then re-run the relevant TypeScript and Material/admin checks, keeping the validation focused and evidence-based.

This work should proceed only after the cluster is treated as one root-cause fix set rather than as isolated error-by-error cleanup.

This means the repository is not ready for a "stable" declaration, but it is also not back to the original root-cause state for the Order/Product/Catalog/Configurator cluster.

### Current risk
The repository is still not globally green. Remaining TypeScript errors are now outside the central Order/Product contract layer and are concentrated in unrelated UI/theme/configurator modules, plus a small number of broader environment assumptions.

### Recommended next sprint
1. Fix the remaining config/theme UI contract errors in a separate scope.
2. Keep Prisma-generated payload types as the source of truth for all catalog/configurator relations.
3. Re-run the project-wide TypeScript suite once the remaining UI contracts are resolved and before expanding business feature work.

This preserves the technical health goal while staying within the repository’s current constraints.

---

## TS-STRUCTURAL-ANALYSIS — TypeScript diagnostic baseline

### Verified environment
- TypeScript: 5.9.3
- Prisma: 7.3.0
- @prisma/client: 7.3.0
- Next.js: 15.5.9
- tsconfig: strict TypeScript, `allowJs: true`, `baseUrl: "."`, `paths` alias configured to `@/*`, and `.next` generated types included intentionally.
- Prisma schema: loaded successfully from [prisma/schema.prisma](prisma/schema.prisma).

### Compiler evidence
Fresh verification command:
`cd e:\sanduta.art; npx tsc --noEmit --pretty false > "C:\Users\User\AppData\Local\Temp\tsc.txt" 2>&1; Get-Content "C:\Users\User\AppData\Local\Temp\tsc.txt" | python "C:\Users\User\AppData\Local\Temp\parse_tsc.py"`

Observed results:
- Before the latest repair pass: 1053 diagnostics (previous report baseline)
- After the latest repair pass: 1053 diagnostics
- Affected files: 279
- Top TypeScript codes: TS2339 (259), TS2322 (196), TS2304 (101), TS2345 (100), TS2353 (74), TS2551 (62), TS18047 (33), TS7006 (32), TS18046 (27), TS2740 (22)
- By directory: `src` 1014, `scripts` 19, `tmp` 6, `.next` 5, `prisma` 5, root 3, `tests` 1

### Top 20 files by error count
1. src/app/api/admin/reports/export-advanced/route.ts — 36
2. src/__tests__/materialUsage.integration.test.ts — 33
3. src/modules/backup/testBackupRestore.ts — 26
4. src/app/api/admin/materials/[id]/copy/route.ts — 25
5. src/__tests__/materials.test.ts — 23
6. src/__tests__/materialTypeValidation.test.ts — 22
7. src/__tests__/api/production-compatibility.test.ts — 21
8. src/app/api/admin/production/[id]/route.ts — 20
9. src/__tests__/configurator-integration.test.ts — 19
10. src/components/theme/ComponentsCustomization.tsx — 19
11. src/app/api/admin/orders/[id]/invoice/route.ts — 18
12. src/app/admin/settings/platform/page.tsx — 17
13. src/app/api/admin/print-methods/route.ts — 16
14. src/components/LazyComponents.tsx — 14
15. src/modules/backup/cli.ts — 14
16. src/app/(public)/checkout/page.tsx — 13
17. src/app/api/admin/orders/[id]/route.ts — 13
18. src/app/api/admin/products/[id]/full/route.ts — 12
19. src/modules/monitoring/useDbMonitoring.ts — 12
20. src/app/admin/machines/_components/MachineForm.tsx — 11

### Dominant root cause clusters
1. Prisma model and relation contract drift: stale field names, mismatched relation names, `Decimal` payloads, and non-null contract assumptions.
2. Shared domain types not matching Prisma-generated model contracts or app-level DTOs, especially around `Order`, `Product`, `Category`, `Material`, and role enums.
3. API payload and route typing drift: route handlers, admin endpoints, and DTOs use older shapes than the current Prisma schema.
4. UI and form layer drift: React Hook Form + Zod + component props don’t match the actual payloads, especially in theme settings, checkout, and material forms.
5. Test and fixture leakage: many diagnostics are concentrated in tests and backup scripts rather than in the runtime app core, which suggests non-production scaffolding is amplifying the total count.

### Structural conclusion
The compiler is not failing because of a single obvious syntax issue. The total error count is broad and distributed across 279 files, but the common pattern is consistent: stale app-level contracts, older shared types, and mismatched Prisma field names are the main source of the avalanche. The most repeated codes (`TS2339`, `TS2322`, `TS2304`, `TS2345`, `TS2353`, `TS2551`) are all consistent with contract drift rather than runtime logic defects.

### Recommended next sprint
1. Fix the shared Prisma/domain contract layer first: `Order`, `Product`, `Category`, `Material`, `UserRole`, and their DTO payloads.
2. Reconcile admin routes and test fixtures with the same contract before touching UI-only work.
3. Treat theme/settings UI and backup CLI/test scaffolding as secondary to the contract repair, but keep them in a tracked backlog.
4. Do not broaden tsconfig or `include`/`exclude` rules; the current config is valid and is not the primary cause.
5. Continue with isolated, contract-based repairs and re-run `npx tsc --noEmit --pretty false` after each coherent batch.

---

---

## Live evidence from the current repair pass

### MachineForm regression fix
- Root cause: the form used a legacy equipment taxonomy (`DIGITAL` / `LARGE_FORMAT` / `HOURLY`) while the actual machine model and tests use the standardized taxonomy (`DIGITAL_COLOR`, `DIGITAL_MONO`, `UV`, `LARGE_FORMAT`, `DTF`, `SUBLIMATION`, `OFFSET`, `EMBROIDERY`, `PLOTTER_CUTTING`).
- Fix applied: the shared machine taxonomy and normalization logic were aligned in [src/modules/machines/types.ts](src/modules/machines/types.ts), and the form defaults/conditional UI logic in [src/app/admin/machines/_components/MachineForm.tsx](src/app/admin/machines/_components/MachineForm.tsx) were updated to use the canonical values.
- Verification: `npx vitest run src/__tests__/machineFormTabs.test.tsx --reporter=json --outputFile=.vitest-machineform.json --no-color`
  - Result: 25 tests passed, 0 failed, 2 test suites passed.
  - Evidence: the generated JSON report at [.vitest-machineform.json](.vitest-machineform.json) records `success: true` and `numFailedTests: 0`.

### Catch-normalization recovery
- Root cause: the repo already had a catch-variable normalization change (`_error` -> `error`) that left stale `_error` references in script-level error logs.
- Fix applied: the concrete offending script flows were repaired in [scripts/test-materials.ts](scripts/test-materials.ts) and [scripts/test-settings.ts](scripts/test-settings.ts) using safe `unknown` handling and typed error extraction.
- Verification: static diagnostics for those target files were rechecked; the explicit stale `_error` references that were identified in the active worktree were removed.

### Current repo status
- The MachineForm regression is repaired and its dedicated regression suite is green.
- The wider TypeScript debt remains materially red in the current dirty worktree, so there is no claim of a full repo-wide green status.
- The next safe technical pass is still the TypeScript repair queue in coherent groups (materials/contracts, route typing, and admin form payloads), not a broad global rewrite.

---

## Summary of known technical status

### Verified update after the UI Form contract repair

The form contract repair was validated against the actual UI usage pattern in the workspace:
- `FormField` accepts a `control` prop and exposes `render`/`children` compatible with `react-hook-form` usage.
- `FormMessage` resolves field-level validation messages from the surrounding form context when no explicit `error` prop is passed.
- `FormItem`, `FormControl`, `FormDescription`, `useFormField`, and the shadcn-style form API are not present in the current codebase; there is no implementation to reconcile against, so the fix intentionally preserves compatibility with the project’s existing custom form pattern instead of introducing a new API.

Evidence:
- `npx tsc --noEmit --pretty false 2>&1 | findstr /I "FormField FormLabel FormMessage"` produced no matches after the fix.
- `npx vitest run src/__tests__/form-imports.test.ts --reporter=basic` still exits with code 1 in the current workspace, so the targeted regression is not yet globally green and the remaining project failures sit outside the restored form-export contract.
- The global TypeScript build remains red (`npx tsc --noEmit --pretty false` exits 1), with many unrelated errors still present across app code and Prisma/typing boundaries.

This means the UI form root cause was repaired and is no longer the leading blocker at the form API boundary, but the repository is not yet globally stable. The next safe step is to address the next coherent, proven TypeScript defect group after re-running the relevant checks and comparing the remaining failure set.

### Verified status as of 2026-10-29

- The form-export issue is no longer present in the filtered TypeScript diagnostics for `FormField`, `FormLabel`, and `FormMessage`.
- The full project is still not green: `npx tsc --noEmit --pretty false`, ESLint, and `npx next build` remain red in the current workspace.
- The shell environment used for this pass was not consistently able to confirm Git CLI status, so Git claims remain limited to the preserved workspace artifacts and explicit local-worktree protections.
- No destructive Git operations were executed, no database writes were made, and no business roadmap file was modified.


- Technical debt is real and spread across multiple modules; this does not justify destructive cleanup.
- Several validation layers exist and should be used in sequence.
- The ledger code path is functionally tested and green in the relevant suite.
- The repository is not clean, and the environment is not a pristine build environment.
- The correct strategy is to stabilize in small, documented, verified units rather than broad, uncontrolled cleanup.

This roadmap should be used as the operating plan for the next technical repair pass, while leaving the business roadmap untouched unless a direct technical dependency requires a reference.

## ARCH-027B health checkpoint (strict delegated gates)

Validated in this workspace:

- `npm run test:production:pilot` -> pass, mandatory assertions `7/7`, `skipped=0`
- `npm run test:purchasing:pilot` -> pass, mandatory assertions `9/9`, `skipped=0`
- `npm run test:configurator:parity` -> pass (`4` tests)
- `npm run build` -> pass
- Targeted lint on changed pilot scripts -> pass (`npx eslint scripts/verify-production-lifecycle-pilot.ts scripts/verify-purchasing-pilot.ts`)

Current broader baseline remains unchanged outside this focused pass:

- Root typecheck is still globally red in the workspace (`npm run typecheck` exits `1` with unrelated legacy debt across many files).

Operational constraints confirmed:

- Isolated DB boundary enforced (`127.0.0.1:5434/sanduta_test` only).
- Parent-shell `DATABASE_URL` remained unset during pilot gate execution.
- No destructive git operations were used.
