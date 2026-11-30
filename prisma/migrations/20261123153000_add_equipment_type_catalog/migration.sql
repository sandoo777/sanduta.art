-- EQP-025B.1: aditiv, no modifications to existing machine data.
CREATE TABLE IF NOT EXISTS "equipment_type_catalog" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "parentId" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "equipment_type_catalog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "equipment_type_catalog_code_key"
  ON "equipment_type_catalog"("code");

CREATE INDEX IF NOT EXISTS "equipment_type_catalog_parentId_sortOrder_idx"
  ON "equipment_type_catalog"("parentId", "sortOrder");

CREATE INDEX IF NOT EXISTS "equipment_type_catalog_isActive_idx"
  ON "equipment_type_catalog"("isActive");

ALTER TABLE "equipment_type_catalog"
  ADD CONSTRAINT "equipment_type_catalog_parentId_fkey"
  FOREIGN KEY ("parentId") REFERENCES "equipment_type_catalog"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
