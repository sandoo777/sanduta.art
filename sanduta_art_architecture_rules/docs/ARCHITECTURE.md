# SANDUTA.ART — System Architecture

## 1. Purpose

SANDUTA.ART is intended to become an ERP/CRM platform for a printing and advertising production company. It must support the operational lifecycle from customer request and quotation through order confirmation, material planning, procurement, production, delivery, and reporting.

This document describes the proposed target architecture. It is not an audit of the current repository.

## 2. System context

```text
                 Employees / Managers
                         |
                         v
                 FRONTEND APPLICATION
                    Next.js / React
                         |
                    HTTPS / REST
                         |
                         v
                  BACKEND APPLICATION
                    NestJS / Node
                         |
          +--------------+---------------+
          |              |               |
       Domain         Application    Presentation
       modules          use cases      REST API
          |              |               |
          +--------------+---------------+
                         |
                    Infrastructure
                         |
                      Prisma
                         |
                    PostgreSQL
```

Frontend and backend are separate applications, independently buildable and deployable. They may live in separate repositories or in a monorepo with strict project boundaries. Repository choice is an operational decision; architectural independence is mandatory.

## 3. Modular monolith

The backend starts as one deployable application with internal bounded contexts. This avoids distributed-system complexity while retaining clear module boundaries.

A module owns its business behavior and controls changes to its data. Other modules interact through public interfaces or events, not by reaching into internal repositories or tables.

## 4. Candidate bounded contexts

| Context | Responsibility |
|---|---|
| Identity & Access | Users, roles, permissions |
| Customers | Customer profiles and contacts |
| Catalog / Products | Product definitions and configurable options |
| Materials & Inventory | Material catalog, stock, reservations, movements |
| Print Methods & Equipment | Production technologies, machines, capabilities |
| Pricing | Quotes, pricing rules, cost breakdowns |
| Orders | Customer orders and commercial lifecycle |
| Production | Jobs, operations, scheduling, consumption |
| Procurement | Suppliers, purchase orders, receipts |
| Reporting | Read models and management reports |

Boundaries must be validated against real workflows and terminology with company staff.

## 5. Dependency direction

```text
Presentation ─┐
Infrastructure┘
              v
         Application
              v
            Domain
```

Domain is the center and must not depend on frameworks, persistence, or transport. Application orchestrates use cases. Infrastructure implements technical ports. Presentation adapts HTTP requests to application operations.

## 6. Data ownership

- Each bounded context owns the rules for changing its data.
- Cross-context reads should use explicit query interfaces or dedicated read models.
- Cross-context writes must go through the owning context's application API.
- Avoid one giant shared domain model.
- A shared database is acceptable for a modular monolith, but shared tables and direct cross-module writes are not.
- Reporting may use optimized read models without becoming the owner of transactional data.

## 7. Critical workflows

### Order confirmation
1. Validate customer and order details.
2. Validate product configuration.
3. Obtain a pricing calculation from Pricing.
4. Confirm the commercial terms and save a price snapshot.
5. Request material availability/reservation according to agreed business policy.
6. Record the order transition and publish relevant events.

### Production
1. Create production jobs from confirmed order lines.
2. Plan operations, machines, and materials.
3. Reserve required materials.
4. Record actual material consumption and production progress.
5. Complete jobs through valid state transitions.
6. Reconcile actual versus estimated costs and quantities.

### Procurement receipt
1. Record supplier delivery.
2. Validate received quantities and material identity.
3. Create inventory movements.
4. Update purchase order receipt status.
5. Make stock available according to inspection/quality rules, if applicable.

## 8. Integration strategy

Use synchronous application interfaces for immediate operations. Use domain/integration events for downstream reactions. Introduce an outbox when reliable delivery is required. Add external brokers only when operational scale or integration requirements justify them.

## 9. Deployment and environments

Maintain separate configuration for development, test/staging, and production. Use environment variables or a secrets manager for credentials. Run database migrations through a controlled deployment process. Backups and restore tests are required before production use.

## 10. Architecture governance

Significant decisions must be recorded in ADRs. Any exception to RULES.md must include:
- Rule being deviated from.
- Reason.
- Scope and risks.
- Alternatives considered.
- Review date or condition for reconsideration.
