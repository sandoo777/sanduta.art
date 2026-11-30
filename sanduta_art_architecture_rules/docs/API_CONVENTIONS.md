# SANDUTA.ART — API Conventions

## 1. Contract-first approach

- Maintain OpenAPI specifications in `contracts/`.
- Generate frontend clients and types from the specification where practical.
- API changes must be reviewed for backward compatibility.
- Do not expose persistence models as API schemas.

## 2. Naming and resources

Use plural resource names and consistent casing, for example:
- `/api/v1/orders`
- `/api/v1/products`
- `/api/v1/materials`
- `/api/v1/production-jobs`

Use HTTP methods according to their semantics:
- GET: read.
- POST: create or execute a command.
- PUT: replace a resource where appropriate.
- PATCH: partial update.
- DELETE: delete only where business policy permits.

For important business commands, explicit action endpoints may be clearer than generic status updates, e.g. `POST /orders/{id}/confirm`.

## 3. DTOs and validation

- Define request and response DTOs explicitly.
- Validate types, formats, ranges, and required fields.
- Treat all client input as untrusted.
- Return only fields the caller is authorized to see.
- Avoid accepting arbitrary entity-shaped payloads for updates.

## 4. Errors

Use a consistent error format, preferably aligned with Problem Details (RFC 9457) or an equivalent documented structure.

Include:
- Stable error code.
- Human-readable message.
- Field-level validation details where appropriate.
- Correlation/request ID.

Do not expose stack traces, SQL, secrets, or internal implementation details.

## 5. Pagination, filtering, sorting

- Define a consistent pagination strategy.
- Set sensible maximum page sizes.
- Whitelist sortable and filterable fields.
- Document defaults and limits.
- Use cursor pagination for large or frequently changing datasets when appropriate.

## 6. Idempotency and concurrency

- Use idempotency keys for commands where retries could duplicate orders, receipts, payments, or stock movements.
- Use optimistic concurrency/version fields or another explicit conflict strategy for concurrent edits.
- Return clear conflict responses when the resource has changed.

## 7. Security

- Authenticate and authorize every protected operation.
- Do not rely on frontend visibility rules.
- Avoid leaking whether sensitive records exist to unauthorized callers.
- Rate-limit sensitive or abuse-prone endpoints as appropriate.

## 8. Documentation and compatibility

- Document authentication, permissions, examples, errors, and pagination.
- Mark deprecated fields/endpoints and provide a migration period.
- Breaking changes require a versioning and rollout plan.
