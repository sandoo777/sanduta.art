# Backend Rules — SANDUTA.ART

**Status:** Proposed baseline
**Architecture:** DDD + Clean Architecture + Modular Monolith
**Stack:** TypeScript, Node.js, NestJS, PostgreSQL, Prisma

## 1. Core principles

1. Apply Domain-Driven Design (DDD) to model real printing-business concepts.
2. Apply Clean Architecture to keep business rules independent of frameworks and persistence.
3. Keep the backend as a modular monolith until a concrete scaling or organizational need justifies service extraction.
4. Follow SOLID, separation of concerns, dependency inversion, and single responsibility.
5. Prefer explicit, understandable solutions over speculative abstractions.
6. Treat business correctness and data integrity as higher priorities than implementation convenience.

## 2. Backend responsibilities

The backend is the authority for:
- Business rules and workflows.
- Pricing and cost calculations.
- Inventory reservations, movements, and consumption.
- Order and production state transitions.
- Authentication and authorization.
- Data persistence and audit history.
- Integrations, background jobs, and reporting data.

The frontend must never be trusted to enforce business rules or permissions.

## 3. DDD bounded contexts

Start with these candidate bounded contexts. Confirm and refine them with domain experts; do not assume this list is final.

- Identity & Access
- Customers
- Catalog / Products
- Materials & Inventory
- Print Methods & Equipment
- Pricing
- Orders
- Production
- Procurement
- Reporting

Each context must have:
- A documented purpose and scope.
- Its own domain model and business rules.
- Explicit public application interfaces.
- Clear ownership of data and state transitions.
- Tests for critical invariants.

A module must not update another module's tables through direct Prisma calls. Cross-context collaboration must use public application interfaces, commands, queries, or domain/integration events.

## 4. Clean Architecture layers

Each module should use the following layers where complexity warrants them:

### Domain
Contains entities, value objects, aggregates, domain services, domain events, specifications, and repository interfaces.

Rules:
- No NestJS, HTTP, Prisma, database, or framework imports.
- No transport-specific DTOs.
- Enforce business invariants here.
- Keep domain types independent from persistence models.

### Application
Contains use cases, command/query handlers, orchestration, application DTOs, ports, and transaction boundaries.

Rules:
- Depends on Domain, not on Infrastructure.
- Coordinates workflows; does not duplicate domain rules.
- Defines the interfaces required from external systems.
- Exposes explicit operations such as `ConfirmOrder`, `ReserveMaterials`, and `CompleteProduction`.

### Infrastructure
Contains Prisma repository implementations, database mappings, external service adapters, file storage, email, queues, and technical integrations.

Rules:
- Implements ports defined by inner layers.
- Maps persistence records to/from domain objects.
- Keeps Prisma-specific code inside this layer.

### Presentation
Contains NestJS controllers, guards, pipes, interceptors, request/response mapping, and API documentation.

Rules:
- Controllers stay thin.
- Validate transport input and delegate to application use cases.
- Never contain business calculations or direct database access.

## 5. Suggested backend structure

```text
backend/
├── src/
│   ├── modules/
│   │   ├── orders/
│   │   │   ├── domain/
│   │   │   ├── application/
│   │   │   ├── infrastructure/
│   │   │   └── presentation/
│   │   ├── pricing/
│   │   ├── products/
│   │   ├── materials/
│   │   ├── production/
│   │   └── procurement/
│   ├── shared/
│   │   ├── domain/
│   │   ├── application/
│   │   └── infrastructure/
│   └── main.ts
├── prisma/
├── test/
└── package.json
```

Do not create global `controllers/`, `services/`, and `repositories/` folders that mix unrelated business domains.

## 6. Dependency rules

The allowed dependency direction is:

```text
Presentation ─┐
              ├──> Application ───> Domain
Infrastructure┘
```

- Domain must not import Application, Infrastructure, or Presentation.
- Application must not import Infrastructure or Presentation.
- Infrastructure implements interfaces owned by inner layers.
- Modules must not create circular dependencies.
- Shared code must contain genuinely generic concepts only; do not use `shared` as a dumping ground.
- Avoid importing another module's internal files. Import only its explicitly exposed public API.

Enforce these boundaries with lint rules or architecture tests where practical.

## 7. Domain modeling

- Use entities when identity and lifecycle matter.
- Use value objects for concepts defined by their values, such as `Money`, `Dimension`, `Quantity`, and `MeasurementUnit`.
- Use aggregates to protect consistency boundaries.
- Keep aggregate roots responsible for enforcing their invariants.
- Do not create an aggregate for every database table.
- Do not expose ORM entities as domain entities.
- Use domain services only when behavior does not naturally belong to an entity or value object.
- Use domain events for meaningful facts that have occurred, not as a substitute for every method call.

## 8. Use cases and transactions

Important business operations must be explicit use cases. Examples:
- CreateDraftOrder
- ConfirmOrder
- CalculateQuote
- ReserveMaterials
- ReleaseMaterialReservation
- StartProductionJob
- RecordMaterialConsumption
- CompleteProductionJob
- ReceivePurchaseOrder

A use case must define:
- Preconditions.
- Authorization requirements.
- Transaction boundary.
- Expected result.
- Failure cases.
- Events emitted, if any.

Use database transactions for operations that must commit atomically. Keep transaction orchestration in the application layer through an abstraction or unit-of-work port; implement it in Infrastructure.

## 9. Pricing engine

Pricing is a dedicated domain capability, not a collection of frontend formulas or scattered service methods.

It should support, as required by validated business needs:
- Material cost and waste.
- Printing method and machine cost.
- Setup and preparation costs.
- Finishing operations.
- Quantity tiers.
- Labor and overhead.
- Minimum prices.
- Discounts, margins, and taxes.

Rules:
1. Use decimal-safe arithmetic for money; do not use JavaScript floating-point arithmetic for financial totals.
2. Define currency, precision, rounding mode, and rounding stage explicitly.
3. Separate pricing inputs, calculation strategies, and calculation results.
4. Return a transparent calculation breakdown.
5. Version pricing configurations and strategies.
6. Store a price/quote snapshot when an order is confirmed.
7. Historical orders must not silently change when current prices or formulas change.
8. Cover boundary values and representative real-world examples with unit tests.
9. Do not assume all products share one formula; select strategies by product/process configuration.
10. Keep pricing independent of Prisma and HTTP.

## 10. Inventory and production integrity

- Represent stock changes as immutable or append-only inventory movements; corrections should be compensating movements.
- Distinguish physical/on-hand, reserved, available, and consumed quantities.
- Define units of measure and conversion rules explicitly.
- Make reservation and consumption operations transactional.
- Protect against concurrent overselling using appropriate database constraints, locking, or optimistic concurrency.
- Define whether negative stock is allowed; default to disallowed unless the business explicitly approves an exception.
- Record the source reference for each movement (order, production job, purchase receipt, adjustment).
- Production jobs must have explicit state transitions and traceability to orders.
- Material consumption must be traceable to production jobs.
- Reversals and corrections must be auditable.

## 11. Domain events and asynchronous work

- Prefer direct application calls for synchronous workflows with clear ownership.
- Use events when another context needs to react to a business fact.
- Start with in-process events if sufficient.
- Use a transactional outbox when event delivery must be reliable across a database commit and asynchronous processing.
- Event handlers must be idempotent and have retry/dead-letter handling where applicable.
- Do not introduce Kafka, RabbitMQ, or another broker without a demonstrated requirement.

## 12. API and validation

- Expose REST APIs with documented OpenAPI contracts.
- Use explicit request and response DTOs.
- Never return Prisma records directly.
- Validate all untrusted input at the API boundary.
- Enforce business invariants again in the domain/application layer.
- Use consistent error codes and response formats.
- Add pagination, filtering, and sorting to collection endpoints where needed.
- Use idempotency keys for operations where duplicate submissions could create financial or inventory errors.
- Treat API versioning as a compatibility strategy, not a requirement to version every endpoint immediately.

## 13. Security and authorization

- Enforce authorization on the backend for every protected operation.
- Use least privilege and role/permission-based access control.
- Do not rely on hidden buttons or frontend route guards as security controls.
- Store secrets outside source control.
- Hash passwords with a suitable password hashing algorithm if local credentials are used.
- Protect against injection, insecure direct object references, and mass assignment.
- Audit sensitive operations.
- Never log passwords, tokens, or unnecessary personal/customer data.

## 14. Testing

Required test levels:
- Unit tests for domain rules and use cases.
- Integration tests for Prisma repositories and transaction behavior.
- API tests for authorization, validation, and response contracts.
- End-to-end tests for critical business workflows.

Priority test areas:
- Pricing and rounding.
- Order state transitions.
- Inventory reservations and concurrent updates.
- Purchase receipt and stock increase.
- Production consumption and completion.
- Authorization boundaries.
- Idempotent request handling.

Tests must use realistic domain scenarios. Do not mock the domain logic being tested.

## 15. Observability and audit

- Use structured logs with correlation/request IDs.
- Capture unexpected errors and relevant operational metrics.
- Do not log secrets or sensitive payloads.
- Maintain audit records for critical business changes.
- Audit records should identify actor, action, target, timestamp, and relevant before/after values where appropriate.
- Monitor background jobs, retries, and failures.

## 16. Code quality and delivery gates

Every pull request must pass:
- TypeScript strict checks.
- ESLint.
- Unit tests.
- Relevant integration/API tests.
- Production build.
- Database migration checks.

Rules:
- Do not use `any` without a documented, narrowly scoped reason.
- Do not suppress compiler or lint errors just to pass CI.
- Do not catch and silently ignore exceptions.
- Do not add dependencies without explaining the need.
- Do not merge unreviewed database migrations.
- Every bug fix should add a regression test where practical.

## 17. Forbidden practices

- Business logic in controllers or frontend components.
- Prisma imports in Domain or Application.
- Direct cross-module database writes.
- Returning ORM models as API contracts.
- Uncontrolled circular dependencies.
- One generic service handling unrelated domains.
- Stock changes without movements.
- Recalculating confirmed historical orders using current pricing rules.
- Floating-point arithmetic for monetary values.
- Unvalidated state transitions.
- Silent exception handling.
- Premature microservices or message brokers.

## 18. Definition of Done

A backend feature is complete only when:
- Its bounded context and ownership are clear.
- Business rules are implemented in the correct layer.
- Authorization and validation are implemented.
- Persistence changes have migrations.
- Critical behavior has automated tests.
- API contracts and documentation are updated.
- Logs/audit requirements are addressed.
- CI checks pass.
