# Architecture Gap Analysis

This document compares the adopted target architecture in [sanduta_art_architecture_rules/README.md](../sanduta_art_architecture_rules/README.md) and the linked architecture documents with the current repository implementation.

The aim is not to rewrite existing behavior in this task. The purpose is to identify architectural drift, document risk, and define the migration path required to align the repo with the adopted architecture.

## 1. Architecture baseline used for comparison

The adopted framework is defined in:

- [sanduta_art_architecture_rules/README.md](../sanduta_art_architecture_rules/README.md)
- [sanduta_art_architecture_rules/docs/ARCHITECTURE.md](../sanduta_art_architecture_rules/docs/ARCHITECTURE.md)
- [sanduta_art_architecture_rules/docs/DOMAIN_MODEL.md](../sanduta_art_architecture_rules/docs/DOMAIN_MODEL.md)
- [sanduta_art_architecture_rules/docs/BUSINESS_RULES.md](../sanduta_art_architecture_rules/docs/BUSINESS_RULES.md)
- [sanduta_art_architecture_rules/docs/DATABASE_RULES.md](../sanduta_art_architecture_rules/docs/DATABASE_RULES.md)
- [sanduta_art_architecture_rules/docs/API_CONVENTIONS.md](../sanduta_art_architecture_rules/docs/API_CONVENTIONS.md)
- [sanduta_art_architecture_rules/backend/RULES.md](../sanduta_art_architecture_rules/backend/RULES.md)
- [sanduta_art_architecture_rules/frontend/RULES.md](../sanduta_art_architecture_rules/frontend/RULES.md)
- [sanduta_art_architecture_rules/docs/ADR/0001-separate-frontend-backend.md](../sanduta_art_architecture_rules/docs/ADR/0001-separate-frontend-backend.md)
- [sanduta_art_architecture_rules/docs/ADR/0002-modular-monolith.md](../sanduta_art_architecture_rules/docs/ADR/0002-modular-monolith.md)

## 2. Documentation precedence and adoption rule

### 2.1 Native Windows PostgreSQL verification status for ARCH-006 and ARCH-009

This repository already contains the intended isolated PostgreSQL test pattern and it was completed using a native Windows PostgreSQL cluster rather than Docker:

- [docker-compose.yml](../docker-compose.yml) defines the expected dedicated `db-test` service pattern for CI and future Docker-based environments.
- [scripts/prisma-test-migrate.ts](../scripts/prisma-test-migrate.ts) enforces the dedicated sandbox database rules and rejects production/dev targets.
- [src/test/test-db.ts](../src/test/test-db.ts) and [src/test/integration-prisma.ts](../src/test/integration-prisma.ts) guard the test DB URL and prevent accidental writes to shared databases.
- [src/__tests__/order-pricing-lock-postgres.test.ts](../src/__tests__/order-pricing-lock-postgres.test.ts) and [src/__tests__/inventory-concurrency-postgres.test.ts](../src/__tests__/inventory-concurrency-postgres.test.ts) are the live PostgreSQL verification tests for Orders and Inventory.
- [scripts/verify-postgres-integration.ts](../scripts/verify-postgres-integration.ts) now performs host/port/db/data-directory verification and fails closed when the target cannot be positively identified.

The verified native environment is:

- PostgreSQL version: `15.18`
- Binary path: `E:\Program\PostgreeSQL\bin`
- Host: `127.0.0.1`
- Port: `5434`
- Database: `sanduta_test`
- User: `sanduta_test`
- Data directory: `E:\pg-sanduta-test`

The ordinary development PostgreSQL service on port 5432 was left untouched. The dedicated 5434 cluster was created as a separate data directory, started with `pg_ctl`, and then validated via `SELECT current_database(), current_user, inet_server_addr(), inet_server_port(), current_setting('data_directory');`.

The repository is now in a verified state for the DB-only work scope: real PostgreSQL concurrency verification passed for Orders and Inventory using the dedicated loopback test cluster. The repo-wide TypeScript compiler, however, remains red outside this focused DB fix scope and should still be treated as a separate baseline issue.

Future development must use the following sequence:

1. Adopted architecture documents and approved ADRs.
2. Approved business rules and API/database contracts.
3. Current Prisma schema and implementation as evidence of existing behavior.
4. Architecture migration roadmap.
5. Technical stabilization roadmap.

If a rule in the adopted architecture conflicts with the current implementation, the conflict must be recorded as a gap and resolved by migration, not by silent behavioral rewrite.

## 3. Gap analysis

| Area | Architectural requirement | Actual implementation | Evidence | Compliance status | Risk | Recommended correction | Priority |
|---|---|---|---|---|---|---|---|
| Backend structure | Separate frontend and backend; clean domain boundaries; modular monolith proposed for backend | Current repo is a single Next.js app with API routes embedded inside the application and business logic mixed into route handlers | [src/app/api/admin/orders/[id]/route.ts](../src/app/api/admin/orders/[id]/route.ts), [src/app/api/admin/production/[id]/route.ts](../src/app/api/admin/production/[id]/route.ts), [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts) | Partial / non-compliant | High. Business logic is coupled to HTTP transport and route lifecycle. | Introduce explicit domain/application layers behind the current API entry points and migrate route logic incrementally. | P0 |
| Domain logic in route handlers | Application/business logic should live in use cases or domain services, not transport controllers | Route handlers perform validation, transition rules, stock checks, audit logic, and persistence orchestration directly | [src/app/api/admin/orders/[id]/route.ts](../src/app/api/admin/orders/[id]/route.ts), [src/app/api/admin/production/[id]/route.ts](../src/app/api/admin/production/[id]/route.ts), [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts) | Non-compliant | High. Hard to test, reuse, and protect against accidental rule drift. | Extract orchestration into domain/application services while keeping route adapters thin. | P0 |
| Direct Prisma dependency | Prisma should be treated as infrastructure, not domain or presentation | API routes import Prisma directly and use it as the primary coordination mechanism | [src/lib/prisma.ts](../src/lib/prisma.ts), [src/lib/auth-helpers.ts](../src/lib/auth-helpers.ts), [src/app/api/admin/orders/[id]/route.ts](../src/app/api/admin/orders/[id]/route.ts) | Non-compliant | High. Hard boundary enforcement; makes future backend extraction harder. | Add repository/port abstraction and move Prisma usage behind infrastructure adapters. | P0 |
| Orders / Production boundaries | Order and production are separate bounded contexts with explicit ownership and state transitions | Order and production routes both orchestrate status transitions and job lifecycles directly in one app stack | [src/app/api/admin/orders/[id]/route.ts](../src/app/api/admin/orders/[id]/route.ts), [src/app/api/admin/production/[id]/route.ts](../src/app/api/admin/production/[id]/route.ts) | Partial / non-compliant | High. Changes in one context can silently affect the other. | Define clear aggregate ownership, transition policies, and event contracts between Order and Production. | P0 |
| Materials / Inventory ownership | Inventory is a domain concern with explicit stock movement ledger | Material consumption updates inventory and stock in the same route transaction, with partial stock logic and movement creation | [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts) | Partial / non-compliant | High. Business invariant risk around oversell, correction, and movement traceability. | Centralize inventory operations under a dedicated inventory module with immutable movement ledger semantics. | P0 |
| Pricing / confirmed price | Confirmed order must preserve price snapshot; pricing should be a domain capability | Current route code often computes or mutates order values in the API layer and relies on current pricing logic | [src/app/api/admin/orders/[id]/route.ts](../src/app/api/admin/orders/[id]/route.ts), [src/lib/order-status-transitions.ts](../src/lib/order-status-transitions.ts) | Partial / non-compliant | High. Historical order value drift can create financial and customer disputes. | Define authoritative price snapshot and pricing service boundaries; store immutable order totals and pricing breakdowns at confirmation time. | P0 |
| Stock movement history | Database rules require a movement ledger and immutable source records | Movement creation exists in a helper, but domain ownership and explicit ledger discipline must be standardized before broad changes | [src/lib/stock-movements.ts](../src/lib/stock-movements.ts), [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts) | Partial / compliant in parts, not fully governed | Medium-High. Historical corrections and reconciliation are vulnerable without complete ownership rules. | Define standardized movement types, references, and audit policy; restrict direct stock mutation by domain service. | P1 |
| Transactions and consistency | Domain rules require explicit transactional boundaries with safety for reservation and consumption | Route-level transactions are used, but they are not separated into domain use cases or bounded context services | [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts) | Partial / compliant in narrow cases | High. As app complexity grows, transaction logic becomes harder to reason about and audit. | Move transaction orchestration into application services with clear invariants and unit tests. | P0 |
| Authentication and authorization | Backend is authoritative for auth and authorization; frontend guards are UX only | Current app uses server-side helpers and route-role checks in Next.js, which is consistent with the current architecture but not with the adopted backend boundary | [src/lib/auth-helpers.ts](../src/lib/auth-helpers.ts), [src/lib/auth-middleware.ts](../src/lib/auth-middleware.ts), [middleware.ts](../middleware.ts) | Partial / current implementation is acceptable for the legacy app, but not the target architecture | Medium. Future refactors must preserve authorization policy despite boundary changes. | Carry authz policy into backend service layer when backend is extracted, keeping route-level guards as adapters only. | P1 |
| API contracts and OpenAPI | Contract-first approach with OpenAPI as source of truth | Current repo stores many implementation docs but not a canonical OpenAPI contract under a dedicated contracts package | [sanduta_art_architecture_rules/contracts/README.md](../sanduta_art_architecture_rules/contracts/README.md), [contracts/README.md](../contracts/README.md) in this repo if present; current app is an implementation-first codebase | Non-compliant | High. Frontend and backend can drift without contract governance. | Create a canonical contract and generate client types from it; treat the implementation as a consumer of the contract. | P0 |
| Testing and deployment architecture | Separate applications require independent deployability and CI checks | Repository is a single app with Next.js, Prisma, and server routes; deployment still follows the monorepo-as-app model | [package.json](../package.json), [next.config.ts](../next.config.ts), [docker-compose.yml](../docker-compose.yml) | Partial / non-compliant with the target architecture | Medium. This is acceptable for current app, but it creates duplication risk when the backend is extracted later. | Keep the migration path explicit and preserve current deployment until targeted backend split is approved. | P2 |

## 4. Architectural observations

### 4.1 Next.js API routes are the current implementation baseline

The current repo is a Next.js application with server routes under [src/app/api](../src/app). This is a valid implementation model for the current app, but it does not match the target architecture's proposed separate backend application and modular monolith.

### 4.2 Business rules are concentrated in transport handlers

The production, order, and material routes perform orchestration and validation directly. This is operationally convenient in a single-app codebase, but it violates the separation-of-concerns principle in the adopted architecture.

### 4.3 Prisma is used as the system-of-record, which is acceptable for the current implementation but not as the final domain boundary

The schema in [prisma/schema.prisma](../prisma/schema.prisma) and the helper usage in [src/lib/auth-helpers.ts](../src/lib/auth-helpers.ts) show that Prisma is currently used as the persistence layer and is also tightly coupled to route logic. The adopted architecture expects Prisma to be infrastructure-only, with domain logic independent of it.

### 4.4 Order and production lifecycles require explicit domain ownership

The app currently has multiple transition rules in the route and library layer. That is evidence of needed business logic but not enough to satisfy the target architecture requirement of separate bounded contexts and explicit application services.

### 4.5 Inventory and material consumption need governance as a first-class domain

The route [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts) performs consumption, stock decrement, and movement creation in one flow. This is correct as an implementation pattern for a legacy app, but the adopted architecture expects a more explicit domain ownership model and immutable movement ledger.

## 5. Compliance summary

The current codebase is only partially aligned with the target architecture.

- Current app is operationally working and business logic is embedded in a monolithic Next.js codebase.
- Adopted target architecture requires separation of concerns, explicit domain boundaries, API contracts, and migration discipline.
- The repository does not yet satisfy the target model as-is, but it remains compatible with a phased migration plan.

## 6. Verified delegated-auth security boundary (ARCH-024B)

The current pilot boundary between the Next.js app and the local NestJS backend is now validated using real HTTP and database evidence rather than a purely static review.

The verified implementation pattern remains intentionally conservative:
- the Next.js route retains the real user session and role check;
- the stage-2 delegated backend request uses an HMAC-signed identity payload with a scoped role and audience;
- the NestJS receiver validates the signature, token, scope, expiry, and local loopback source before allowing the action;
- the backend performs a fresh database lookup of the current user and rejects stale or revoked roles even when the signed claim still says `ADMIN`.

The live verification gate is in [scripts/verify-delegated-auth.ts](../scripts/verify-delegated-auth.ts) and is executed via `npm run test:delegated-auth:verify`.

This is a current evidence-based boundary verification, not a claim of full backend extraction or a replacement of the production NextAuth system. It confirms that the existing shared boundary is fail-closed under the tested attack and permission-change scenarios.

## 7. Recommended next steps

1. Treat the architecture package as the approved target design.
2. Keep the current implementation as the baseline for migration.
3. Add explicit boundary checks and architecture tests around domain modules before extracting any code.
4. Progressively migrate business logic from route handlers into domain/application services.
5. Only then split the backend into a separate deployable application or service boundary if required by the business and ADR criteria.

This task does not migrate application code. It establishes the gap analysis and migration path needed before any architectural rework begins.

## 7. ARCH-019 backend foundation pilot status

The repository now includes an isolated NestJS backend foundation under [backend/src](../backend/src). It is intentionally separate from the Next.js application and does not replace or modify the live Next.js API behavior.

The new backend has two purposes:


The Product Configurator pilot is only available in the backend app and is gated to non-production environments, while the active public Next.js route remains the real production-facing behavior.

This keeps the migration effort honest: the backend is structurally separated and buildable independently, but the website traffic, route contracts, and public business behavior remain unchanged.

## ARCH-028D verification snapshot (2026-11-12)

Verified in this sprint against isolated PostgreSQL sandbox `127.0.0.1:5434/sanduta_test`:

- `npm run test:db:verify` passed (`EXIT_CODE=0`).
- `npm run test:delegated-replay:verify` passed with mandatory assertions `15/15`, failed `0`, skipped `0` (`EXIT_CODE=0`).
- `npm run test:delegated-auth:verify` passed (`EXIT_CODE=0`) after aligning replay expectation with durable idempotent success semantics.
- `npm run test:purchasing:pilot` passed with mandatory assertions `9/9`, failed `0`, skipped `0` (`EXIT_CODE=0`).
- `npm run test:orders:pilot` passed (`EXIT_CODE=0`).
- `npm run test:production:pilot` passed with mandatory assertions `7/7`, failed `0`, skipped `0` (`EXIT_CODE=0`).
- `npm run test:materials:pilot` passed (`EXIT_CODE=0`).
- `npm run test:configurator:parity` passed (`EXIT_CODE=0`).

Security semantics confirmed by code and gates:

- missing/invalid delegated identity remains rejected with `401`;
- authenticated but unauthorized roles are rejected with `403`;
- stale DB role, forged signatures, wrong scope/audience, and expired identity remain rejected;
- loopback restriction remains enforced by all pilot controllers.

Remaining architecture-aligned limitation: repository-wide root TypeScript still fails (`npx tsc --noEmit --pretty false`), and this remains outside ARCH-028 scoped remediation.

## 8. ARCH-004 implementation status: Materials & Inventory boundary

### 7.5 Canonical contract baseline for material consumption

The first contract-first boundary established for this sprint is the live production-job material consumption endpoint:

- Canonical OpenAPI document: [sanduta_art_architecture_rules/contracts/openapi.json](../sanduta_art_architecture_rules/contracts/openapi.json)
- Public route: [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts)
- Business use case: [src/modules/materials/application/consumeMaterialForProductionJob.ts](../src/modules/materials/application/consumeMaterialForProductionJob.ts)
- Infrastructure adapter: [src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway.ts](../src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway.ts)

The contract documents the existing public HTTP behavior rather than inventing a new endpoint shape. It locks the URL, method, request payload, success payload, error payloads, auth requirement, and duplicate-stock response semantics to the current implementation and is validated by automated tests against the actual route.

### 7.6 Canonical contract extension for the Production lifecycle PATCH boundary

The next verified boundary is the live production-job lifecycle transition endpoint:

- Canonical OpenAPI document: [sanduta_art_architecture_rules/contracts/openapi.json](../sanduta_art_architecture_rules/contracts/openapi.json)
- Public route: [src/app/api/admin/production/[id]/route.ts](../src/app/api/admin/production/[id]/route.ts)
- Business use case: [src/modules/production/application/transitionProductionJobStatus.ts](../src/modules/production/application/transitionProductionJobStatus.ts)
- Infrastructure adapter: [src/modules/production/infrastructure/prismaProductionJobLifecycleGateway.ts](../src/modules/production/infrastructure/prismaProductionJobLifecycleGateway.ts)

The contract documents the real PATCH lifecycle contract: the same HTTP path, the actual Prisma-backed production status values (`PENDING`, `IN_PROGRESS`, `ON_HOLD`, `COMPLETED`, `CANCELED`), the role-restricted auth model, the validation/error semantics, and the current success payload shape returned by the route. This is still a legacy Next.js adapter, but the orchestration is now delegated to the Production application use case while Prisma remains isolated behind the infrastructure gateway.

This does not claim project-wide OpenAPI governance yet. It establishes the first canonical endpoint contract and the verification pattern for future migration work. Remaining gaps are still concentrated in other admin and reporting endpoints that have not yet been introduced to the contracts package.

### 7.1 Scope covered

Selected first migration slice: production job material consumption.

The operational flow remains in the current Next.js route, but the orchestration logic has been extracted behind a module-local application use case so that the route remains a thin HTTP adapter while the business logic owns the invariant checks and transaction sequence.

### 7.2 New ownership and boundaries

- Domain/application boundary: [src/modules/materials/application/consumeMaterialForProductionJob.ts](../src/modules/materials/application/consumeMaterialForProductionJob.ts)
- Infrastructure boundary: [src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway.ts](../src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway.ts)
- HTTP adapter: [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts)

Ownership is now explicit as follows:

- Materials catalog and unit normalization remain in the Materials module.
- Inventory decrement and stock movement ledger creation are orchestrated through the application use case and implemented by the infrastructure adapter.
- Production job cost reconciliation remains owned by the production job workflow but is updated within the same transaction boundary.

### 7.3 Transaction ownership

The atomic operation is preserved within a single Prisma transaction. The following operations remain together:

- stock validation,
- inventory decrement,
- material stock decrement,
- stock movement ledger creation,
- job material usage creation,
- production job actualCost reconciliation.

This avoids broadening the problem and preserves the current unique job/material constraint as the duplicate-consumption protection mechanism.

### 7.4 Remaining gap

This is not yet a full Clean Architecture backend split. It is an incremental migration step within the current Next.js monolith and deliberately preserves the existing route contract, HTTP URL, and role checks while improving internal separation of concerns.

### 7.5 Purchase Order receiving and Inventory ownership (ARCH-015)

The validated Purchase Order receiving flow is still an HTTP route in [src/app/api/purchase-orders/[id]/receive/route.ts](../src/app/api/purchase-orders/[id]/receive/route.ts), but the orchestration has now been extracted behind a Purchases application use case:

- Application use case: [src/modules/purchasing/application/receivePurchaseOrder.ts](../src/modules/purchasing/application/receivePurchaseOrder.ts)
- Infrastructure adapter: [src/modules/purchasing/infrastructure/prismaPurchaseOrderReceivingGateway.ts](../src/modules/purchasing/infrastructure/prismaPurchaseOrderReceivingGateway.ts)

This keeps the current API contract intact while establishing the ownership boundary expected by the adopted architecture:

- Purchases owns purchase-order lifecycle validation, receipt authorization, and receipt-state transitions.
- Inventory owns inventory balances, stock movement ledger semantics, and stock delta consistency.
- The application layer coordinates the two concerns through a clear port interface without duplicating stock logic inside Purchases.
- Prisma remains infrastructure and the transaction boundary remains the atomic unit for receipt + stock movement + purchase-order status update.

The route remains a thin adapter and the public behavior is unchanged: the endpoint still accepts `receivedQuantities`, still requires the current auth policy, still records the stock movement ledger, still increments inventory, and still marks the PO as `RECEIVED` when the call succeeds.

### 7.6 Canonical Receiving contract and PostgreSQL verification (ARCH-016)

This sprint extends the canonical contract baseline with the live purchase receipt endpoint:

- Canonical OpenAPI document: [sanduta_art_architecture_rules/contracts/openapi.json](../sanduta_art_architecture_rules/contracts/openapi.json)
- HTTP route: [src/app/api/purchase-orders/[id]/receive/route.ts](../src/app/api/purchase-orders/[id]/receive/route.ts)
- Application use case: [src/modules/purchasing/application/receivePurchaseOrder.ts](../src/modules/purchasing/application/receivePurchaseOrder.ts)
- Infrastructure adapter: [src/modules/purchasing/infrastructure/prismaPurchaseOrderReceivingGateway.ts](../src/modules/purchasing/infrastructure/prismaPurchaseOrderReceivingGateway.ts)

The contract preserves the live route shape rather than inventing a new API: it documents the `POST /api/purchase-orders/{id}/receive` URL, the `receivedQuantities` body, the `ok + item` success payload, and the standard `error + timestamp` failure payload returned by the helper layer. The endpoint remains role-guarded for `ADMIN`, `MANAGER`, and `OPERATOR` as required by the current route.

The PostgreSQL verification gate now includes a real purchase-order receiving integration suite in [src/__tests__/purchase-order-receive-postgres.test.ts](../src/__tests__/purchase-order-receive-postgres.test.ts) and the script [scripts/verify-postgres-integration.ts](../scripts/verify-postgres-integration.ts). The command remains fail-closed if `TEST_DATABASE_URL` is missing or points at the wrong test host/port/database; this protects the isolated `127.0.0.1:5434/sanduta_test` cluster and avoids accidental use of the development server on port 5432.

### 7.7 Products / Catalog configurator extraction (ARCH-017)

The next narrow architecture slice is the product configurator read flow for the catalog domain:

- HTTP adapter: [src/app/api/products/[id]/configurator/route.ts](../src/app/api/products/[id]/configurator/route.ts)
- Application use case: [src/modules/products/application/getProductConfigurator.ts](../src/modules/products/application/getProductConfigurator.ts)
- Infrastructure adapter: [src/modules/products/infrastructure/prismaProductConfiguratorGateway.ts](../src/modules/products/infrastructure/prismaProductConfiguratorGateway.ts)
- Mapping logic: [src/lib/products/mapProductToConfigurator.ts](../src/lib/products/mapProductToConfigurator.ts)

This preserves the current live contract while moving the orchestration out of the route. The route remains a thin HTTP adapter and only translates the `GET /api/products/{id}/configurator` request to the application use case result. The product lookup still honors the live rules: product must be active, the lookup accepts either `id` or `slug`, missing pricing returns `422`, and a missing or inactive product returns `404` with the same public message.

The configuration payload still mirrors the current Prisma-backed catalog shape: product metadata, active options, materials, print methods, finishing options, defaults, pricing, and image metadata remain precisely as produced by the live mapper. This is a true boundary extraction, not a change in the public API or pricing engine.

The remaining architectural gap is still that the broader repository remains a single Next.js app with most business logic in route handlers. This extracted slice improves domain ownership for Catalog / Products without claiming full Products migration or a separate backend.

### 7.8 Independent backend runtime verification and parity status (ARCH-020)

The backend foundation was validated as an independently executable HTTP runtime from compiled output, without changing the live Next.js production path.

Verified runtime evidence:

- Independent startup command: `node backend/dist/backend/src/main.js`.
- Startup host binding now defaults to loopback in [backend/src/main.ts](../backend/src/main.ts), and the runtime was verified on `127.0.0.1:4110`.
- Real HTTP health check succeeded: `GET /health` returned `200` with non-sensitive payload fields (`ok`, `service`, `timestamp`, `uptimeSeconds`).
- Real HTTP negative configurator path succeeded: `GET /dev/products/:id/configurator` returned `404` for missing candidates, preserving safe failure semantics.

Verification checks completed for this sprint:

- `npm run backend:typecheck` -> exit `0`
- `npm run backend:build` -> exit `0`

## 9. ARCH-025 Materials consumption NestJS pilot status

The next bounded migration slice now includes a dedicated NestJS pilot endpoint for one operation only: consume material for a production job.

Verified boundary artifacts:

- Next.js adapter with feature-flag delegation path: [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts)
- Shared application use case (single business source): [src/modules/materials/application/consumeMaterialForProductionJob.ts](../src/modules/materials/application/consumeMaterialForProductionJob.ts)
- Shared Prisma gateway (single infrastructure source): [src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway.ts](../src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway.ts)
- Next.js delegated backend client: [src/modules/materials/infrastructure/materialConsumptionBackendClient.ts](../src/modules/materials/infrastructure/materialConsumptionBackendClient.ts)
- NestJS module/controller/service:
	- [backend/src/materials/materials.module.ts](../backend/src/materials/materials.module.ts)
	- [backend/src/materials/materials.controller.ts](../backend/src/materials/materials.controller.ts)
	- [backend/src/materials/materials.service.ts](../backend/src/materials/materials.service.ts)

Verification evidence captured in this workspace:

- `npm run backend:typecheck` -> exit `0`
- `npm run backend:build` -> exit `0`
- `npx vitest run src/__tests__/consume-material-usecase.test.ts src/__tests__/jobs-consume-material.test.ts src/__tests__/consume-material-openapi.test.ts src/__tests__/inventory-integrity.test.ts src/__tests__/inventory-concurrency-postgres.test.ts --reporter=dot` -> exit `0`
- `npm run test:materials:pilot` -> exit `0`
- `npm run test:delegated-auth:verify` -> exit `0`

The ARCH-025 pilot remains intentionally limited:

- no broad module cutover,
- no public API path changes,
- no production activation by default,
- no bypass of Next.js role checks,
- no second copy of domain business logic.

## 10. ARCH-026 Orders lifecycle NestJS pilot status

ARCH-026 extends the delegated migration pattern to one Orders bounded-context operation: changing an order lifecycle status through the existing admin endpoint.

Verified implementation boundaries:

- Next.js adapter with feature-flag delegation path: [src/app/api/admin/orders/[id]/status/route.ts](../src/app/api/admin/orders/[id]/status/route.ts)
- Shared Orders application use case (reused, not duplicated): [src/modules/orders/application/transitionOrderStatus.ts](../src/modules/orders/application/transitionOrderStatus.ts)
- Existing transition rules and lock semantics reused:
	- [src/lib/order-status-transitions.ts](../src/lib/order-status-transitions.ts)
	- [src/modules/orders/application/orderPricingLock.ts](../src/modules/orders/application/orderPricingLock.ts)
	- [src/domains/orders/repositories/OrdersRepository.ts](../src/domains/orders/repositories/OrdersRepository.ts)
- Next.js delegated backend client: [src/modules/orders/infrastructure/orderStatusBackendClient.ts](../src/modules/orders/infrastructure/orderStatusBackendClient.ts)
- NestJS Orders pilot module:
	- [backend/src/orders/orders.module.ts](../backend/src/orders/orders.module.ts)
	- [backend/src/orders/orders.controller.ts](../backend/src/orders/orders.controller.ts)
	- [backend/src/orders/orders.service.ts](../backend/src/orders/orders.service.ts)

Verified ARCH-026 gate and tests:

- `npm run test:orders:pilot` -> exit `0`
- `npx vitest run src/__tests__/admin-order-status-route.test.ts src/__tests__/order-status-openapi.test.ts src/__tests__/order-status-concurrency-postgres.test.ts src/__tests__/order-price-lock.test.ts src/__tests__/order-status-transition.test.ts src/__tests__/order-pricing-lock-postgres.test.ts --reporter=dot` -> 6 files passed, 15 tests passed, 0 skipped, exit `0`

Behavioral guarantees validated by the pilot:

- existing OrderStatus values are reused (no invented `CONFIRMED` state);
- status transitions remain governed by existing `canTransitionOrderStatus` / `applyOrderStatusTransition` rules;
- confirmed commercial pricing lock remains intact (price/item edits remain guarded by pricing-lock boundaries);
- unauthorized and viewer actors cannot mutate order status;
- delegated requests are signature/audience/scope/expiry validated and role-checked against current DB state;
- backend-unavailable delegated path fails closed (503/504) with no mutation.

Remaining production blocker to document explicitly:

- replay-protection durability is still limited to current delegated HMAC freshness checks (`issuedAt` + `nonce` integrity) and lacks a durable nonce-store for cross-process replay invalidation; production cutover remains blocked until this is addressed.
- `npm run backend:test` -> exit `0`
- `npx vitest run src/__tests__/product-configurator-usecase.test.ts src/__tests__/product-configurator-openapi.test.ts` -> exit `0`
- `npx vitest run src/__tests__/backend-http-runtime-parity.test.ts` -> exit `0` with tests skipped when `TEST_DATABASE_URL` is not set
- `npm run test:configurator:parity` -> exit `1` fail-fast when `TEST_DATABASE_URL` is absent

Scope-limited technical change for independent runtime portability:

- Import paths used by the backend runtime chain were switched to relative paths in:
	- [backend/src/products/products.module.ts](../backend/src/products/products.module.ts)
	- [backend/src/products/products.service.ts](../backend/src/products/products.service.ts)
	- [src/modules/products/application/getProductConfigurator.ts](../src/modules/products/application/getProductConfigurator.ts)
	- [src/modules/products/infrastructure/prismaProductConfiguratorGateway.ts](../src/modules/products/infrastructure/prismaProductConfiguratorGateway.ts)
	- [src/lib/products/mapProductToConfigurator.ts](../src/lib/products/mapProductToConfigurator.ts)
	- [src/modules/configurator/types.ts](../src/modules/configurator/types.ts)

Current remaining gap:

- ARCH-020B is currently blocked in this workspace because `TEST_DATABASE_URL` is not configured in the shell or local env files, so the isolated DB identity and fixture-dependent positive HTTP checks cannot be executed.
- The new mandatory parity gate is fail-fast by design via [scripts/verify-configurator-parity.ts](../scripts/verify-configurator-parity.ts): it now rejects missing/invalid sandbox DB targets, requires an eligible read-only fixture lookup, and fails if required tests are skipped.
- This is treated as an evidence gap, not a behavior rewrite: public Next.js API behavior remains unchanged and backend pilot behavior remains development-only.

## ARCH-027B strict delegated integration evidence

Strict gates were re-established for the Production and Purchasing delegated pilots with fail-closed behavior and mandatory assertion accounting.

Validated commands (isolated DB target only):

- `npm run test:production:pilot` -> exit `0`; mandatory assertions `total=7, passed=7, failed=0, skipped=0`
- `npm run test:purchasing:pilot` -> exit `0`; mandatory assertions `total=9, passed=9, failed=0, skipped=0`
- `npm run test:configurator:parity` -> exit `0` (4/4 tests)
- `npm run build` -> exit `0`

Implementation evidence:

- [scripts/verify-production-lifecycle-pilot.ts](../scripts/verify-production-lifecycle-pilot.ts): strict authenticated login, dedicated test-owned fixtures/users, direct delegated 401/forged-signature checks, wrong-secret delegation probe, admin transition success, viewer 403 immutability check, zero-skips enforcement.
- [scripts/verify-purchasing-pilot.ts](../scripts/verify-purchasing-pilot.ts): strict authenticated receive flow, direct delegated auth-layer acceptance check, inventory + stock-movement mutation assertions, viewer 403 immutability check, duplicate receive no-mutation guard, missing-PO 404 requirement, zero-skips enforcement.

Safety boundary remained unchanged: all checks were executed against the isolated PostgreSQL sandbox at `127.0.0.1:5434/sanduta_test` with parent-shell `DATABASE_URL` unset.
