# ADR 0002: Start with a Modular Monolith

- **Status:** Proposed
- **Date:** 2026-11-07

## Context

The product requires multiple related business capabilities, but the current team and operational scale do not establish a need for distributed services.

## Decision

Build one backend deployment organized into DDD bounded contexts with enforced module boundaries.

## Consequences

Positive:
- Simpler deployment and local development.
- ACID transactions are available for workflows spanning owned modules where carefully designed.
- Lower operational overhead.
- Clear boundaries preserve the option to extract services later.

Costs:
- Module boundaries must be actively enforced.
- A single deployment can create coordinated release requirements.
- Shared database usage requires disciplined ownership.

## Revisit when

A bounded context has independent scaling, availability, security, deployment, or team-ownership requirements that justify extraction.
