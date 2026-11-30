-- DRAFT ONLY — not applied. Add persistent Machine <-> catalog relation and node kind.
BEGIN;

CREATE TYPE "EquipmentTypeCatalogKind" AS ENUM ('FAMILY', 'GROUP', 'EQUIPMENT_TYPE');

ALTER TABLE "equipment_type_catalog"
  ADD COLUMN "kind" "EquipmentTypeCatalogKind";

ALTER TABLE "machines"
  ADD COLUMN "equipmentTypeCatalogItemId" TEXT;

CREATE INDEX "equipment_type_catalog_kind_idx"
  ON "equipment_type_catalog"("kind");

CREATE INDEX "machines_equipmentTypeCatalogItemId_idx"
  ON "machines"("equipmentTypeCatalogItemId");

ALTER TABLE "machines"
  ADD CONSTRAINT "machines_equipmentTypeCatalogItemId_fkey"
  FOREIGN KEY ("equipmentTypeCatalogItemId")
  REFERENCES "equipment_type_catalog"("id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;

-- Deterministic backfill for the initial catalog only.
-- Custom/category nodes with ambiguous roles remain kind NULL and require explicit review.
UPDATE "equipment_type_catalog"
SET "kind" = 'FAMILY'
WHERE "code" LIKE 'eqp.family.%';

UPDATE "equipment_type_catalog"
SET "kind" = 'GROUP'
WHERE "code" LIKE 'eqp.feeding.%'
   OR "code" LIKE 'eqp.tech.%';

UPDATE "equipment_type_catalog"
SET "kind" = 'EQUIPMENT_TYPE'
WHERE "code" LIKE 'eqp.type.%';

-- Idempotent Finishing family and subtypes. Existing rows are preserved.
INSERT INTO "equipment_type_catalog"
  ("id", "code", "name", "description", "parentId", "kind", "sortOrder", "isActive", "createdAt", "updatedAt")
VALUES
  ('eqp.family.finishing', 'eqp.family.finishing', 'Finisare',
   'Echipamente fizice folosite pentru operațiuni de finisare.', NULL,
   'FAMILY', 9, TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "equipment_type_catalog"
  ("id", "code", "name", "description", "parentId", "kind", "sortOrder", "isActive", "createdAt", "updatedAt")
SELECT 'eqp.type.finishing-cutting', 'eqp.type.finishing-cutting', 'Tăiere / Capsare', NULL,
       family."id", 'EQUIPMENT_TYPE', 0, TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "equipment_type_catalog" family
WHERE family."code" = 'eqp.family.finishing'
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "equipment_type_catalog"
  ("id", "code", "name", "description", "parentId", "kind", "sortOrder", "isActive", "createdAt", "updatedAt")
SELECT 'eqp.type.finishing-lamination', 'eqp.type.finishing-lamination', 'Laminare', NULL,
       family."id", 'EQUIPMENT_TYPE', 1, TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "equipment_type_catalog" family
WHERE family."code" = 'eqp.family.finishing'
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "equipment_type_catalog"
  ("id", "code", "name", "description", "parentId", "kind", "sortOrder", "isActive", "createdAt", "updatedAt")
SELECT 'eqp.type.finishing-binding', 'eqp.type.finishing-binding', 'Legare / Băgăuire', NULL,
       family."id", 'EQUIPMENT_TYPE', 2, TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "equipment_type_catalog" family
WHERE family."code" = 'eqp.family.finishing'
ON CONFLICT ("code") DO NOTHING;

COMMIT;
