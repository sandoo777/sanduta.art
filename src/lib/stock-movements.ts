import { prisma } from '@/lib/prisma';

export type StockMovementDirection = 'IN' | 'OUT';
export type StockMovementType =
  | 'PURCHASE_RECEIPT'
  | 'PRODUCTION_CONSUMPTION'
  | 'MATERIAL_CONSUMPTION'
  | 'INVENTORY_SYNC'
  | 'MANUAL_ADJUSTMENT'
  | 'RETURN'
  | 'CANCELLATION';

export type StockMovementAuditStatus = 'history complete' | 'history incomplete';

export type StockMovementInput = {
  materialId: string;
  inventoryItemId?: string | null;
  direction: StockMovementDirection;
  type: StockMovementType;
  quantity: number;
  unit: string;
  referenceType?: string | null;
  referenceId?: string | null;
  actorId?: string | null;
  note?: string | null;
  idempotencyKey?: string | null;
};

function normalizeStockMovementPayload(input: StockMovementInput) {
  const quantity = Number(input.quantity);
  const materialId = String(input.materialId ?? '').trim();

  if (!materialId) {
    throw new Error('Stock movement materialId is required');
  }

  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error('Stock movement quantity must be a finite positive number');
  }

  const unit = (input.unit ?? 'unit').trim() || 'unit';
  const key = (input.idempotencyKey ?? buildStockMovementIdempotencyKey(input)).trim();

  return {
    materialId,
    inventoryItemId: input.inventoryItemId ?? null,
    direction: input.direction,
    type: input.type,
    quantity,
    unit,
    referenceType: input.referenceType ?? null,
    referenceId: input.referenceId ?? null,
    actorId: input.actorId ?? null,
    note: input.note ?? null,
    idempotencyKey: key,
  };
}

function samePayload(existing: Record<string, any>, normalized: ReturnType<typeof normalizeStockMovementPayload>) {
  return (
    existing?.materialId === normalized.materialId &&
    existing?.direction === normalized.direction &&
    existing?.type === normalized.type &&
    Number(existing?.quantity ?? 0) === Number(normalized.quantity) &&
    String(existing?.unit ?? '') === String(normalized.unit) &&
    (existing?.referenceType ?? null) === (normalized.referenceType ?? null) &&
    (existing?.referenceId ?? null) === (normalized.referenceId ?? null) &&
    (existing?.inventoryItemId ?? null) === (normalized.inventoryItemId ?? null)
  );
}

export function buildStockMovementIdempotencyKey(input: StockMovementInput) {
  const base = [
    String(input.materialId ?? '').trim(),
    input.direction,
    input.type,
    input.referenceType ?? 'generic',
    input.referenceId ?? 'no-reference',
    String(Number(input.quantity)),
    String(input.unit ?? 'unit').trim() || 'unit',
  ].join(':');

  return `stock:${base}`;
}

export async function createStockMovementRecord(input: StockMovementInput, client: any = prisma) {
  const normalized = normalizeStockMovementPayload(input);
  const lookup = client.stockMovement?.findUnique ?? client.stockMovement?.findFirst;

  const existing = await lookup?.({
    where: { idempotencyKey: normalized.idempotencyKey },
    select: {
      id: true,
      materialId: true,
      inventoryItemId: true,
      direction: true,
      type: true,
      quantity: true,
      unit: true,
      referenceType: true,
      referenceId: true,
      idempotencyKey: true,
    },
  });

  if (existing) {
    if (!samePayload(existing, normalized)) {
      throw new Error(`Stock movement idempotency key "${normalized.idempotencyKey}" was reused with a different payload`);
    }
    return existing;
  }

  try {
    const created = await client.stockMovement?.create?.({
      data: normalized,
    });

    if (created) {
      return created;
    }

    return null;
  } catch (error: any) {
    if (error?.code === 'P2002' || error?.code === '23505') {
      const duplicate = await lookup?.({
        where: { idempotencyKey: normalized.idempotencyKey },
        select: {
          id: true,
          materialId: true,
          inventoryItemId: true,
          direction: true,
          type: true,
          quantity: true,
          unit: true,
          referenceType: true,
          referenceId: true,
          idempotencyKey: true,
        },
      });

      if (duplicate) {
        if (!samePayload(duplicate, normalized)) {
          throw new Error(`Stock movement idempotency key "${normalized.idempotencyKey}" was reused with a different payload`);
        }
        return duplicate;
      }
    }

    throw error;
  }
}

export async function getStockMovementAudit(
  client: any = prisma,
  options: {
    openingMaterialStockById?: Record<string, number>;
    openingInventoryQuantityById?: Record<string, number>;
  } = {}
) {
  const materials = await client.material.findMany({
    select: { id: true, name: true, stock: true },
  });

  const inventoryItems = client.inventoryItem
    ? await client.inventoryItem.findMany({
        select: {
          id: true,
          materialId: true,
          quantity: true,
          material: {
            select: { name: true },
          },
        },
      })
    : [];

  const movementRows = await client.stockMovement.groupBy({
    by: ['materialId', 'direction'],
    _sum: { quantity: true },
  });

  const inventoryMovementRows = await client.stockMovement.groupBy({
    by: ['materialId', 'inventoryItemId', 'direction'],
    _sum: { quantity: true },
  });

  const movementMap = new Map<string, { inbound: number; outbound: number }>();
  const inventoryMovementMap = new Map<string, { inbound: number; outbound: number }>();

  for (const row of movementRows) {
    const materialId = String(row.materialId);
    const qty = Number(row._sum?.quantity ?? 0);
    const direction = String(row.direction);
    const current = movementMap.get(materialId) ?? { inbound: 0, outbound: 0 };

    if (direction === 'IN') {
      current.inbound = qty;
    } else if (direction === 'OUT') {
      current.outbound = qty;
    }

    movementMap.set(materialId, current);
  }

  for (const row of inventoryMovementRows) {
    const key = row.inventoryItemId ? String(row.inventoryItemId) : `material:${String(row.materialId)}`;
    const qty = Number(row._sum?.quantity ?? 0);
    const direction = String(row.direction);
    const current = inventoryMovementMap.get(key) ?? { inbound: 0, outbound: 0 };

    if (direction === 'IN') {
      current.inbound = qty;
    } else if (direction === 'OUT') {
      current.outbound = qty;
    }

    inventoryMovementMap.set(key, current);
  }

  const materialAudit = materials.map((material: { id: string; name: string; stock: number | string }) => {
    const ledger = movementMap.get(material.id) ?? { inbound: 0, outbound: 0 };
    const currentStock = Number(material.stock ?? 0);
    const ledgerDelta = ledger.inbound - ledger.outbound;
    const openingBalance = options.openingMaterialStockById?.[material.id];
    const historyStatus: StockMovementAuditStatus = openingBalance === undefined ? 'history incomplete' : 'history complete';
    const expectedStock = openingBalance !== undefined ? openingBalance + ledgerDelta : null;
    const isDiscrepancy = expectedStock !== null ? Math.abs(currentStock - expectedStock) > 0.0001 : false;

    return {
      entityType: 'material',
      entityId: material.id,
      materialId: material.id,
      materialName: material.name,
      currentStock,
      ledgerIn: ledger.inbound,
      ledgerOut: ledger.outbound,
      ledgerDelta,
      difference: currentStock - ledgerDelta,
      openingBalance: openingBalance ?? null,
      historyStatus,
      isDiscrepancy,
    };
  });

  const inventoryAudit = inventoryItems.map((item: { id: string; materialId: string; quantity: number | string; material: { name: string } }) => {
    const ledger = inventoryMovementMap.get(item.id) ?? { inbound: 0, outbound: 0 };
    const currentQuantity = Number(item.quantity ?? 0);
    const ledgerDelta = ledger.inbound - ledger.outbound;
    const openingBalance = options.openingInventoryQuantityById?.[item.id];
    const historyStatus: StockMovementAuditStatus = openingBalance === undefined ? 'history incomplete' : 'history complete';
    const expectedQuantity = openingBalance !== undefined ? openingBalance + ledgerDelta : null;
    const isDiscrepancy = expectedQuantity !== null ? Math.abs(currentQuantity - expectedQuantity) > 0.0001 : false;

    return {
      entityType: 'inventoryItem',
      entityId: item.id,
      materialId: item.materialId,
      materialName: item.material?.name ?? null,
      currentStock: currentQuantity,
      ledgerIn: ledger.inbound,
      ledgerOut: ledger.outbound,
      ledgerDelta,
      difference: currentQuantity - ledgerDelta,
      openingBalance: openingBalance ?? null,
      historyStatus,
      isDiscrepancy,
    };
  });

  return [...materialAudit, ...inventoryAudit];
}
