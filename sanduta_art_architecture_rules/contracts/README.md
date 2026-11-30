# API Contracts

Store OpenAPI specifications and shared API contract artifacts here.

Suggested:
- `openapi.yaml` — canonical API specification.
- Generated TypeScript client output should be produced by a repeatable build step.
- Do not manually maintain duplicate frontend DTO definitions when they can be generated from the contract.

The canonical contract for the first staged endpoint is [openapi.json](./openapi.json). It documents the live production-job material consumption flow and the Production lifecycle PATCH flow, and is validated by automated tests in [src/__tests__/consume-material-openapi.test.ts](../../src/__tests__/consume-material-openapi.test.ts) and [src/__tests__/production-openapi-contract.test.ts](../../src/__tests__/production-openapi-contract.test.ts).

The OpenAPI document should be introduced and expanded endpoint by endpoint. Do not invent endpoint schemas before the corresponding use cases and business rules are understood.
