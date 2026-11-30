-- Ensure each stock movement has a single logical idempotency key across the ledger.
-- This is required to prevent duplicate stock updates when the same logical operation is retried.
-- The migration is intentionally not executed in this workspace; apply it only in a controlled environment.
CREATE UNIQUE INDEX IF NOT EXISTS "stock_movements_idempotency_key_key"
ON "stock_movements" ("idempotencyKey");
