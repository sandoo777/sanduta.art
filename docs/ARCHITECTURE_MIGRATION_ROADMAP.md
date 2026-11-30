# Architecture Migration Roadmap

This roadmap defines a gradual path from the current implementation to the adopted architecture described in [sanduta_art_architecture_rules/README.md](../sanduta_art_architecture_rules/README.md) and the related architecture documents.

The roadmap is intentionally conservative. It preserves existing production functionality and data while separating business rules, contracts, and infrastructure responsibilities over time.

## 1. Objectives

- Preserve current production behavior and data integrity.
- Move from route-centric business logic to clear domain/application services.
- Separate frontend and backend responsibilities as defined by the adopted ADRs.
- Establish API contracts as the canonical boundary between UI and business logic.
- Avoid introducing a new architectural debt while the legacy implementation remains operational.

## 2. Documentation precedence

When a rule conflicts with the current implementation, the decision order is:

1. Adopted architecture documents and approved ADRs.
2. Approved business rules and API/database contracts.
3. Current Prisma schema and code as evidence of current behavior.
4. This migration roadmap.
5. Technical stabilization roadmap.

The current implementation must not silently change business behavior to match a preferred architecture. Gaps must be tracked, reviewed, and migrated deliberately.

## 3. Guiding principles

- No broad rewrite in a single release.
- No migration to NestJS or a separate backend during this task.
- Keep the legacy app running while introducing architecture boundaries.
- Do not move application code based on naming alone; move only after domain ownership is established.
- Require explicit acceptance criteria and verification before closing any migration phase.

## 4. Phase 0 — Baseline and freeze

### Goal
Establish a safe baseline before any architectural refactor.

### Activities
- Freeze the current production behavior and critical business flows.
- Document current APIs, workflows, and required data invariants.
- Confirm the current Prisma schema and database constraints.
- Identify ownership boundaries for Order, Production, Materials, Inventory, and Pricing.
- Capture a current regression baseline via tests and smoke runs.

### Dependencies
- Current codebase and schema are stable enough for comparison.
- Clear list of critical business workflows and customer-facing flows.

### Verification
- Existing tests pass for critical flows.
- Snapshot of API behavior captured.
- No data loss or schema drift during the freeze.

### Acceptance criteria
- The team has a current-state map of the app and an audit trail for the migration start point.

## 5. Phase 1 — Boundary definition and domain ownership

### Goal
Document domain ownership and stop expanding architectural debt.

### Activities
- Define bounded contexts for Orders, Production, Materials & Inventory, Pricing, Customers, and Procurement.
- Specify public interfaces and module ownership for each context.
- Mark direct Prisma dependencies and cross-context writes as prohibited unless explicitly justified.
- Map existing route logic to the owning domain or application service.

### Dependencies
- The architecture package and ADRs are approved as the target baseline.
- Business stakeholders confirm the domain model and main workflows.

### Risks
- Hidden business assumptions remain in route handlers.
- Domain ownership may be reinterpreted differently by different teams.

### Verification
- Each major workflow has an owning module and explicit interface.
- No new code introduces direct cross-context database writes outside the owning infrastructure layer.

### Acceptance criteria
- A documented ownership map exists for all major business domains.

## 6. Phase 2 — Extract domain and application services

### Goal
Move business logic out of route handlers into domain/application layers without changing external behaviors.

### Activities
- Extract reusable services for status transitions, pricing logic, material consumption, reservation rules, and order confirmation.
- Keep route handlers as HTTP adapters only.
- Standardize validation, error translation, and authorization flow.
- Introduce explicit use cases for order confirmation, material reservation, and production completion.

### Dependencies
- Phase 1 domain ownership is documented and accepted.
- Regression tests cover current flow behavior.

### Risks
- Logic duplicated during extraction could cause drift.
- Hidden side effects may be exposed if route adapters are not preserved exactly.

### Verification
- Unit and integration tests cover service behavior before and after extraction.
- API responses remain stable for existing clients.
- Key transactional invariants remain intact.

### Acceptance criteria
- Critical business rules are no longer embedded in route handlers.
- Route adapters delegate to service objects with explicit contracts.

## 7. Phase 3 — Contract-first API governance

### Goal
Establish a canonical API contract and treat it as the design boundary.

### Activities
- Create the OpenAPI definitions in the contracts package.
- Define request and response DTOs and error schemas.
- Stop introducing undocumented route-specific payloads.
- Generate or verify frontend client types from the contract.

### Dependencies
- Domain/application services are stable enough to define meaningful DTOs.
- Current client flows are compared to contract changes.

### Risks
- Contract drift can create hidden client breakage.
- Teams may bypass the contract and continue using ad hoc payloads.

### Verification
- Contract linting and examples validate request/response compatibility.
- Frontend client generation is reproducible and versioned.

### Acceptance criteria
- OpenAPI is the declared contract for new or changed business operations.

### Phase 3.5 — Isolated NestJS backend foundation and pilot (ARCH-019)

The repo now includes a separate backend foundation under [backend/src](../backend/src) that follows the adopted modular-monolith direction without disrupting the live Next.js app.

The backend foundation includes:

- a standalone NestJS bootstrap in [backend/src/main.ts](../backend/src/main.ts);
- a health check endpoint at `/health` to verify backend startup without exposing secrets;
- a development-only configurator pilot route at `/dev/products/:id/configurator` that reuses the existing use case and gateway from [src/modules/products/application/getProductConfigurator.ts](../src/modules/products/application/getProductConfigurator.ts) and [src/modules/products/infrastructure/prismaProductConfiguratorGateway.ts](../src/modules/products/infrastructure/prismaProductConfiguratorGateway.ts);
- an isolated module structure with no direct React, Next.js, NextAuth, or frontend component coupling.

This is deliberately not a public API cutover:

- the production-facing Next.js route remains the active app route;
- the backend is only a separate, independently buildable application foundation;
- the pilot is guarded to development use and does not replace the existing frontend traffic or service boundary.

The next step is to stabilize the backend module boundaries and add only the business flows that can be preserved safely from the shared application layer.

### ARCH-028D verification closure (2026-11-12)

Current pilot matrix status after ARCH-028 compatibility fixes:

- Delegated auth + replay baseline: green (`test:delegated-auth:verify`, `test:delegated-replay:verify`).
- Purchasing, Orders, Production, Materials pilots: green when executed independently.
- PostgreSQL sandbox verification (`test:db:verify`): green on `127.0.0.1:5434/sanduta_test`.
- Configurator parity pilot: green.
- Backend independent checks (`backend:typecheck`, `backend:build`, `backend:test`): green.

Interpretation for migration governance:

- The delegation pilots are stable enough to continue phased boundary extraction work.
- No bounded-context cutover is approved by this verification alone.
- Global repository TypeScript debt remains open and is still a blocker for any claim of full platform stabilization.

### Canonical contracts established for the first migration slices

The first canonical OpenAPI contract for the materials & inventory bounded context is located at [sanduta_art_architecture_rules/contracts/openapi.json](../sanduta_art_architecture_rules/contracts/openapi.json).

The production lifecycle PATCH boundary is the second verified contract addition in the same canonical document:

- Route: [src/app/api/admin/production/[id]/route.ts](../src/app/api/admin/production/[id]/route.ts)
- Application use case: [src/modules/production/application/transitionProductionJobStatus.ts](../src/modules/production/application/transitionProductionJobStatus.ts)
- Infrastructure adapter: [src/modules/production/infrastructure/prismaProductionJobLifecycleGateway.ts](../src/modules/production/infrastructure/prismaProductionJobLifecycleGateway.ts)

This keeps the API contract aligned to the actual route behavior while preserving the boundary separation already introduced by the Production lifecycle extraction. The contract remains the source of truth for the endpoint shape, and any later backend extraction must preserve this runtime contract unless a deliberate versioning decision is approved.

### Real PostgreSQL verification status for ARCH-006 and ARCH-009

The repository’s isolated PostgreSQL test path has been validated on a dedicated native Windows cluster and is now trusted for the DB concurrency scope.

Current verified status:

- [docker-compose.yml](../docker-compose.yml): still valid as the Docker pattern for environments that support it.
- [scripts/prisma-test-migrate.ts](../scripts/prisma-test-migrate.ts): matches the expected dedicated `127.0.0.1:5434/sanduta_test` target and is compatible with the native cluster model.
- [src/test/test-db.ts](../src/test/test-db.ts): enforces explicit test-DB validation and rejects production/dev DB names.
- [src/__tests__/order-pricing-lock-postgres.test.ts](../src/__tests__/order-pricing-lock-postgres.test.ts): verified against the dedicated native test database.
- [src/__tests__/inventory-concurrency-postgres.test.ts](../src/__tests__/inventory-concurrency-postgres.test.ts): verified against the same dedicated 5434 test database.
- [scripts/verify-postgres-integration.ts](../scripts/verify-postgres-integration.ts): now verifies the loopback host, port 5434, correct DB name, and the expected data directory before it runs the required DB suites.

Verified native Windows setup:

- Start: `& 'E:\Program\PostgreeSQL\bin\pg_ctl.exe' -D 'E:\pg-sanduta-test' -l 'E:\pg-sanduta-test\log.txt' -o '-p 5434 -h 127.0.0.1' start`
- Stop: `& 'E:\Program\PostgreeSQL\bin\pg_ctl.exe' -D 'E:\pg-sanduta-test' stop -m fast`
- Identity check: `SELECT current_database(), current_user, inet_server_addr(), inet_server_port(), current_setting('data_directory');`
- Expected identity: `sanduta_test | sanduta_test | 127.0.0.1 | 5434 | E:/pg-sanduta-test`

The actual verification command is now green:

- `npm run test:db:verify`
- Exit code: `0`

This is the real database proof for the focused Orders and Inventory concurrency work. It does not claim global repo-wide TypeScript cleanliness; the remaining compiler failures are outside the DB verification scope and remain a separate backlog item.

It covers the existing route [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts) and documents the real request/response shapes, validation rules, auth requirement, duplicate-consumption behavior, and stock insufficiency errors.

Governance rules for the contract are intentionally conservative:

- The OpenAPI document is the canonical published contract for this endpoint.
- The implementation must conform to it unless the contract is intentionally revised with explicit approval.
- Any contract change requires a matching implementation update and a regression check.
- Breaking changes require an explicit versioning or migration strategy before release.
- Future NestJS backend modules must preserve the approved shape of this contract while migrating from the current Next.js app.

This phase does not claim broad contract-first governance for the entire application; it establishes the verified contract pattern and the first endpoint boundary only.

### Delegated authentication boundary verification — ARCH-024B

The repo now includes a live end-to-end security gate for the shared Next.js → local NestJS delegated-auth boundary. The verification is intentionally real and uses the isolated PostgreSQL sandbox at `127.0.0.1:5434/sanduta_test` rather than mocks.

Verified behaviors:
- a real authenticated admin session can call the Next.js protected production and purchase routes and trigger the delegated backend call;
- a viewer role is rejected with a 403 before the backend action is executed;
- a stale DB role is rejected even when the delegated header still claims `ADMIN` because the backend re-checks the current user record;
- a forged signature, expired token, and scope mismatch are rejected with the expected 401/403 responses;
- a legitimate delegated request still remains idempotent for duplicate purchase receipt requests because the business flow uses a receipt/idempotency guard and prevents additional inventory drift.

The verification gate is implemented in [scripts/verify-delegated-auth.ts](../scripts/verify-delegated-auth.ts) and is exposed as:

- `npm run test:delegated-auth:verify`

This is the authoritative evidence for the current delegated security boundary within the existing Next.js + NestJS pilot architecture. It does not claim a full backend extraction or project-wide auth redesign, but it does prove that the current shared boundary is fail-closed under the tested attacks and role changes.

### Purchases / Inventory migration slice — ARCH-015

The next explicit bounded-context migration slice is purchase-order receiving and inventory impact:

- HTTP adapter: [src/app/api/purchase-orders/[id]/receive/route.ts](../src/app/api/purchase-orders/[id]/receive/route.ts)
- Application use case: [src/modules/purchasing/application/receivePurchaseOrder.ts](../src/modules/purchasing/application/receivePurchaseOrder.ts)
- Infrastructure adapter: [src/modules/purchasing/infrastructure/prismaPurchaseOrderReceivingGateway.ts](../src/modules/purchasing/infrastructure/prismaPurchaseOrderReceivingGateway.ts)

The migration keeps the runtime behavior stable while improving ownership separation:

- Purchases owns the purchase-order lifecycle and receiving authorization.
- Inventory owns stock updates and the stock movement ledger.
- The application layer coordinates the two boundaries and preserves the same API contract.
- The transaction remains atomic for receipt validation, stock increment, movement creation, and purchase-order state update.

This is intentionally a slice extraction, not a whole-module rewrite: the current app remains a monolithic Next.js app, but the receiving flow now has a clearer application boundary suitable for future backend extraction or NestJS migration.

### Purchases receiving contract and DB verification — ARCH-016

The same bounded slice is now locked to the canonical contract and the isolated PostgreSQL verification flow:

- Contract: [sanduta_art_architecture_rules/contracts/openapi.json](../sanduta_art_architecture_rules/contracts/openapi.json)
- Route: [src/app/api/purchase-orders/[id]/receive/route.ts](../src/app/api/purchase-orders/[id]/receive/route.ts)
- DB verification suite: [src/__tests__/purchase-order-receive-postgres.test.ts](../src/__tests__/purchase-order-receive-postgres.test.ts)
- Guarded verifier: [scripts/verify-postgres-integration.ts](../scripts/verify-postgres-integration.ts)

The contract covers the real `POST /api/purchase-orders/{id}/receive` payload, auth requirement, success response format, and the standard `error + timestamp` business response. The DB verification suite confirms the live PostgreSQL semantics for purchase receiving: inventory increase, stock movement insertion, status update, duplicate prevention, and transaction rollback when the DB transaction is intentionally failed. This remains a slice-specific migration step and does not claim global repo-wide teardown or full Purchasing domain migration.

### Products / Catalog configurator slice — ARCH-017

The next intentionally narrow extraction is the catalog configurator read flow:

- HTTP route: [src/app/api/products/[id]/configurator/route.ts](../src/app/api/products/[id]/configurator/route.ts)
- Application use case: [src/modules/products/application/getProductConfigurator.ts](../src/modules/products/application/getProductConfigurator.ts)
- Infrastructure adapter: [src/modules/products/infrastructure/prismaProductConfiguratorGateway.ts](../src/modules/products/infrastructure/prismaProductConfiguratorGateway.ts)
- Mapping and serialization boundary: [src/lib/products/mapProductToConfigurator.ts](../src/lib/products/mapProductToConfigurator.ts)

This keeps the public behavior stable while separating the catalog read orchestration from transport and persistence. The route still serves the same `GET /api/products/{id}/configurator` contract, still accepts either the product id or slug, still rejects inactive or missing products with `404`, still rejects missing pricing with `422`, and still serializes the same Product/Configurator payload shape used by the front-end client.

This is intentionally a bounded extraction for Catalog / Products. It does not claim that the full Product module is migrated or that a separate backend exists; it proves that a meaningful application boundary can be introduced without changing user-facing behavior or pricing logic.

### Independent NestJS HTTP runtime and parity hardening — ARCH-020

ARCH-020 extends the ARCH-019 backend foundation from compile-level validation to executable runtime evidence.

Completed evidence in this phase:

- Independent backend runtime verified from compiled output (`node backend/dist/backend/src/main.js`) with loopback host binding in [backend/src/main.ts](../backend/src/main.ts).
- Real HTTP health verification succeeded (`GET /health`, status `200`, non-sensitive payload shape).
- Real HTTP missing-product verification succeeded (`GET /dev/products/:id/configurator`, status `404`).
- Backend verification trio remained green:
	- `npm run backend:typecheck` -> exit `0`
	- `npm run backend:build` -> exit `0`
	- `npm run backend:test` -> exit `0`
- Configurator regression and contract checks remained green:
	- `npx vitest run src/__tests__/product-configurator-usecase.test.ts src/__tests__/product-configurator-openapi.test.ts` -> exit `0`
- Mandatory parity gate introduced: `npm run test:configurator:parity` now enforces sandbox DB validation, read-only fixture discovery, and no-skips execution for the ARCH-020B runtime parity suite.

Implementation stabilization included runtime-safe import path adjustments across the backend/product-configurator reuse chain to avoid compiled alias-resolution failures.

Deferred completion item:

- ARCH-020B remains blocked in this workspace until `TEST_DATABASE_URL` is provided for the isolated `127.0.0.1:5434/sanduta_test` sandbox; the gate intentionally fails with nonzero exit instead of reporting a false pass.

This keeps migration discipline intact: no public route cutover, no contract drift, no hidden business behavior rewrite.

### Materials / Inventory consume-material pilot migration — ARCH-025

ARCH-025 extends the same migration discipline to one operation in the Materials / Inventory bounded context: production-job material consumption.

Scope is intentionally narrow:

- the public Next.js API route remains the active adapter;
- a feature flag controls optional delegation to local NestJS in development;
- the business logic remains single-sourced in the shared application use case;
- Prisma transaction orchestration remains single-sourced in the shared infrastructure gateway;
- NestJS only exposes a development-scoped delegated endpoint with shared-signature validation and role re-check against the database.

Verified implementation and runtime evidence:

- Route adapter with delegation switch: [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts)
- Shared use case: [src/modules/materials/application/consumeMaterialForProductionJob.ts](../src/modules/materials/application/consumeMaterialForProductionJob.ts)
- Shared gateway: [src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway.ts](../src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway.ts)
- NestJS module/controller/service:
	- [backend/src/materials/materials.module.ts](../backend/src/materials/materials.module.ts)
	- [backend/src/materials/materials.controller.ts](../backend/src/materials/materials.controller.ts)
	- [backend/src/materials/materials.service.ts](../backend/src/materials/materials.service.ts)
- End-to-end gate: [scripts/verify-materials-pilot.ts](../scripts/verify-materials-pilot.ts)

Validated commands:

- `npm run backend:typecheck` -> exit `0`
- `npm run backend:build` -> exit `0`
- `npm run backend:test` -> exit `0`
- `npx vitest run src/__tests__/consume-material-usecase.test.ts src/__tests__/jobs-consume-material.test.ts src/__tests__/consume-material-openapi.test.ts src/__tests__/inventory-integrity.test.ts src/__tests__/inventory-concurrency-postgres.test.ts --reporter=dot` -> exit `0`
- `npm run test:materials:pilot` -> exit `0`
- `npm run test:delegated-auth:verify` -> exit `0`

This phase does not claim full Materials or Inventory backend migration. It establishes a verified delegated slice that can be expanded only through explicit bounded-context increments.

### ARCH-027B stabilization milestone

Objective: restore strict delegated integration gates for Production and Purchasing pilots without tolerance paths.

Verified outcomes:

- `npm run test:production:pilot` -> exit `0` with mandatory assertions `7/7`, `skipped=0`
- `npm run test:purchasing:pilot` -> exit `0` with mandatory assertions `9/9`, `skipped=0`
- `npm run test:configurator:parity` -> exit `0` (runtime parity gate preserved)
- `npm run build` -> exit `0`

Scope discipline kept in place:

- No mutation of pre-existing user accounts.
- Test-owned users and fixtures are created per run.
- Unauthorized, forged-signature, wrong-secret, role-denial, duplicate, and missing-resource scenarios are mandatory and fail-closed.
- State-mutation assertions are mandatory for successful paths and denial paths.

Reference scripts:

- [scripts/verify-production-lifecycle-pilot.ts](../scripts/verify-production-lifecycle-pilot.ts)
- [scripts/verify-purchasing-pilot.ts](../scripts/verify-purchasing-pilot.ts)

### Orders lifecycle status-transition pilot migration — ARCH-026

ARCH-026 adds the next bounded migration slice for Orders: status transitions through the existing admin endpoint.

Scope remains constrained:

- no new public URL;
- no new business state invention;
- no duplicate lifecycle rule implementation;
- no duplicate pricing-lock logic;
- no broad Orders module rewrite.

Verified architecture path:

- Next.js adapter delegates optionally when feature flag is enabled in development/test:
	- [src/app/api/admin/orders/[id]/status/route.ts](../src/app/api/admin/orders/[id]/status/route.ts)
- Shared application and rule reuse:
	- [src/modules/orders/application/transitionOrderStatus.ts](../src/modules/orders/application/transitionOrderStatus.ts)
	- [src/lib/order-status-transitions.ts](../src/lib/order-status-transitions.ts)
	- [src/modules/orders/application/orderPricingLock.ts](../src/modules/orders/application/orderPricingLock.ts)
- Delegated NestJS pilot endpoint:
	- [backend/src/orders/orders.controller.ts](../backend/src/orders/orders.controller.ts)
	- [backend/src/orders/orders.service.ts](../backend/src/orders/orders.service.ts)
	- [backend/src/orders/orders.module.ts](../backend/src/orders/orders.module.ts)
- Mandatory pilot gate:
	- [scripts/verify-orders-pilot.ts](../scripts/verify-orders-pilot.ts)

Validated command evidence:

- `npm run test:orders:pilot` -> exit `0`
- `npx vitest run src/__tests__/admin-order-status-route.test.ts src/__tests__/order-status-openapi.test.ts src/__tests__/order-status-concurrency-postgres.test.ts src/__tests__/order-price-lock.test.ts src/__tests__/order-status-transition.test.ts src/__tests__/order-pricing-lock-postgres.test.ts --reporter=dot` -> 6 files, 15 tests, 0 skipped, exit `0`

Current migration blockers that prevent production cutover:

- no durable replay-prevention store for delegated nonces;
- delegated path is still development/test-only by design;
- unrelated pre-existing pilot and build blockers remain outside ARCH-026 scope and must be stabilized in dedicated follow-up sprints.

## 8. Phase 4 — Inventory and ledger hardening

### Goal
Align inventory behavior with the database and business rules requirements.

### Activities
- Standardize movement types, source references, and actor metadata.
- Define reservation and consumption invariants.
- Review negative stock policy and correction flows.
- Maintain the movement ledger as the auditable source of truth.

### Dependencies
- Phase 2 service extraction and Phase 3 contract definitions.

### Risks
- Inventory logic is sensitive to concurrency and race conditions.
- Manual corrections can bypass ledger controls.

### Verification
- Inventory tests cover double-consumption, oversell prevention, and correction patterns.
- Ledger data reconciles to stock balances.

### Acceptance criteria
- Material movement history is consistent, auditable, and recoverable.

## 9. Phase 5 — Backend extraction readiness

### Goal
Only after discipline is proven, decide whether to separate into a dedicated backend application.

### Activities
- Validate module boundaries and dependency direction.
- Evaluate whether the team, operations, and business model justify a separate backend deployable unit.
- Decide whether a modular monolith remains sufficient.
- If extraction is approved, implement a proper backend boundary in line with ADR 0001 and ADR 0002.

### Dependencies
- Phases 0–4 complete and accepted.
- Clear operational need for independent deployment, scaling, or team ownership.

### Risks
- Extracting too early adds unnecessary complexity and operational overhead.

### Verification
- Architecture review confirms ownership, API contracts, and data boundaries are stable.
- No critical business flow is blocked by the extraction.

### Acceptance criteria
- A migration decision is justified by evidence, not by convenience.

## 10. Rollout policy

- No phase may skip verification.
- No migration step may silently rewrite business behavior.
- Data and production functionality must remain stable during every phase.
- Each phase must end with explicit acceptance criteria and sign-off.

## 11. Exit conditions for the migration

The migration is considered successful when:

- The current implementation and the adopted architecture are reconciled through explicit documented gaps.
- Business rules live in domain/application layers rather than route handlers.
- API contract and schema documentation are authoritative for changes.
- Inventory, pricing, and order logic have clear ownership and test coverage.
- A separate backend is created only if justified by ADRs and operational needs.

This roadmap intentionally avoids using NestJS or backend separation as an immediate migration step. It preserves the current app while creating a safe path to the adopted architecture.

## 12. ARCH-004 migration slice: Production Job Material Consumption

### Scope completed

This sprint implemented the first controlled extraction in the Materials & Inventory bounded context without changing the public route contract.

### Outcome

- The HTTP route remains [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts).
- The orchestration logic is moved behind [src/modules/materials/application/consumeMaterialForProductionJob.ts](../src/modules/materials/application/consumeMaterialForProductionJob.ts).
- Prisma transaction details and ledger mutation logic are implemented in [src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway.ts](../src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway.ts).
- The route keeps only request parsing, auth entry point, and status mapping.

### API compatibility

The following behaviors remain unchanged:

- URL: /api/jobs/[jobId]/consume-material
- Method: POST
- Request fields: materialId, formatId, width_mm, height_mm, length_mm, quantity, unit
- Success contract: ok: true and usage payload
- Error contract: 400/404/409 responses with the existing field-level shape
- Authorization checks: ADMIN, MANAGER, OPERATOR via requireRole

### Test evidence

The source-level regression suite used in this migration includes the existing route tests and a new use-case test that cover duplicate consumption and the transaction boundary expected by the application layer.

### Next migration sprint

The next logical bounded-context migration is the order/production completion seam, where order status changes and production completion rules are currently still coupled to the admin route layer. This remains a separate phase because it spans more than the material consumption slice and requires broader contract review.
