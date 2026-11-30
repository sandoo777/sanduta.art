# ADR 0001: Separate Frontend and Backend Applications

- **Status:** Proposed
- **Date:** 2026-11-07

## Context

SANDUTA.ART is intended to become an ERP platform with substantial business logic around orders, pricing, materials, inventory, procurement, and production. Keeping UI and backend logic in one Next.js application can blur boundaries and make independent evolution harder.

## Decision

Maintain two independent applications:
- Frontend: Next.js / React.
- Backend: TypeScript backend application, proposed NestJS.

They communicate through documented HTTP APIs and OpenAPI contracts. They may be stored in separate repositories or in a monorepo, provided they remain independently buildable and deployable.

## Consequences

Positive:
- Clear separation of presentation and business responsibilities.
- Independent deployments and scaling.
- Backend can serve future clients such as mobile apps, kiosks, or integrations.
- Easier enforcement of Clean Architecture on the backend.

Costs:
- API contract maintenance.
- Separate deployment/configuration pipelines.
- More explicit handling of authentication, CORS, and API compatibility.

## Alternatives considered

1. Keep all backend logic in Next.js route handlers.
2. Split into microservices immediately.

The first provides less structural separation; the second introduces unnecessary distributed-system complexity at this stage.
