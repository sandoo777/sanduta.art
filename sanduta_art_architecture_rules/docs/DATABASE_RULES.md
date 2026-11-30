# SANDUTA.ART — Database Rules

**Database:** PostgreSQL
**ORM:** Prisma (Infrastructure only)

## 1. General

- PostgreSQL is the transactional source of truth.
- Prisma is a persistence tool, not the domain model.
- Keep Prisma imports and generated types inside Infrastructure.
- Use migrations for all schema changes.
- Review generated SQL for high-risk changes.

## 2. Schema design

- Use primary keys and foreign keys deliberately.
- Add unique constraints for business uniqueness requirements.
- Add indexes based on query patterns and measured performance.
- Define nullability intentionally.
- Use explicit precision and scale for decimal columns.
- Store timestamps consistently; define timezone handling.
- Define deletion, archival, and retention policies.

## 3. Money and quantities

- Do not store money in binary floating-point columns.
- Use PostgreSQL `NUMERIC` with an agreed precision/scale or integer minor units, based on currency and calculation requirements.
- Use explicit currency codes.
- Store physical quantities with sufficient precision for real operations.
- Store units of measure explicitly; never infer units from a numeric value.
- Define rounding and conversion rules in the domain.

## 4. Transactions and concurrency

- Use transactions for multi-record operations that must be atomic.
- Select an isolation/concurrency strategy based on the invariant being protected.
- Prevent double reservation and overselling.
- Consider row-level locks, conditional updates, optimistic concurrency, and unique constraints as appropriate.
- Do not assume a transaction alone prevents every race condition.
- Keep transactions bounded and avoid long-running external calls inside them.

## 5. Inventory ledger

- Record every stock increase/decrease as a movement.
- Do not silently overwrite historical movements.
- Use compensating movements for corrections.
- Store quantity, unit, movement type, source reference, actor, and timestamp.
- A balance table may be maintained as a projection/cache, but it must reconcile to the movement ledger.

## 6. Migrations and production safety

- Never edit production schema manually.
- Never use destructive migration commands against production.
- Review migrations for data loss, locks, table rewrites, and deployment ordering.
- Prefer expand-and-contract migrations for changes requiring application compatibility.
- Back up before high-risk migrations.
- Test restore procedures, not just backup creation.

## 7. Data lifecycle

- Define retention and archival policies.
- Use soft delete only where recovery, audit, or legal requirements justify it.
- Avoid cascading deletes across important financial, order, inventory, and production history.
- Protect personally identifiable and commercially sensitive information.
