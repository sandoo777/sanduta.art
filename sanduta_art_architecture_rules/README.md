# SANDUTA.ART — Architecture Documentation

This repository contains the proposed engineering rules and architecture documentation for SANDUTA.ART.

## Project layout

```text
sanduta-art/
├── frontend/                 # Next.js application
│   └── RULES.md
├── backend/                  # NestJS modular monolith
│   └── RULES.md
├── contracts/                # OpenAPI specifications and API contracts
└── docs/
    ├── ARCHITECTURE.md
    ├── DOMAIN_MODEL.md
    ├── BUSINESS_RULES.md
    ├── API_CONVENTIONS.md
    ├── DATABASE_RULES.md
    └── ADR/
```

## Architecture decisions

- Frontend and backend are separate applications and should be independently buildable and deployable.
- Backend starts as a modular monolith, not as microservices.
- Backend domain boundaries follow DDD bounded contexts.
- Backend dependencies follow Clean Architecture: Domain <- Application <- Infrastructure/Presentation.
- PostgreSQL is the primary database; Prisma is an infrastructure implementation detail.
- OpenAPI is the contract between frontend and backend.

## Important note

This is a proposed architecture baseline, not an audit of the existing repository. Before implementation, compare these rules with the current code, identify migration steps, and record accepted deviations as ADRs.
