import { calculateMaterialConsumption, normalizeMaterialUnit } from '@/modules/materials/inventory';

export type DecimalValue = string | number | { toString(): string };

export type MaterialConsumptionErrorItem = {
  field: string;
  message: string;
};

export type ConsumeMaterialForProductionJobInput = {
  jobId: string;
  materialId: string;
  formatId?: string | null;
  width_mm?: number | string | null;
  height_mm?: number | string | null;
  length_mm?: number | string | null;
  quantity?: number | string | null;
  unit?: string | null;
  actorUserId: string;
};

export type ProductionJobRecord = {
  id: string;
  actualCost?: DecimalValue | null;
};

export type MaterialRecord = {
  id: string;
  name: string;
  materialType?: string | null;
  unit?: string | null;
  purchasePrice?: DecimalValue | null;
  width_mm?: number | null;
  height_mm?: number | null;
  formatId?: string | null;
  format?: { id: string; width_mm?: number | null; height_mm?: number | null } | null;
  consumptionRate?: number | null;
};

export type InventoryRecord = {
  id: string;
  materialId: string;
  quantity: number;
  unit: string;
  costPerUnit: DecimalValue | null;
};

export type MaterialUsageRecord = {
  id: string;
  materialId: string;
  jobId: string;
  quantityUsed: number;
  unit: string;
  cost: DecimalValue;
  area_m2?: number | null;
  length_m?: number | null;
};

export type JobUsageAggregateResult = DecimalValue | null;

export type ProductionJobConsumptionGateway = {
  findProductionJobForUpdate(jobId: string): Promise<ProductionJobRecord | null>;
  findMaterialForConsumption(materialId: string): Promise<MaterialRecord | null>;
  findFormatById(formatId: string): Promise<{ id: string; width_mm?: number | null; height_mm?: number | null } | null>;
  findExistingUsage(jobId: string, materialId: string): Promise<{ id: string } | null>;
  getInventoryForMaterial(materialId: string, fallbackUnit: string, purchasePrice: DecimalValue): Promise<InventoryRecord | null>;
  createStockMovement(input: {
    materialId: string;
    inventoryItemId: string;
    direction: 'IN' | 'OUT';
    type: 'PURCHASE_RECEIPT' | 'PRODUCTION_CONSUMPTION' | 'MATERIAL_CONSUMPTION' | 'INVENTORY_SYNC' | 'MANUAL_ADJUSTMENT' | 'RETURN' | 'CANCELLATION';
    quantity: number;
    unit: string;
    referenceType: string;
    referenceId: string;
    actorId: string;
    note: string;
    idempotencyKey: string;
  }): Promise<{ id: string } | null>;
  decrementInventory(materialId: string, consumed: number): Promise<{ count: number }>;
  decrementMaterialStock(materialId: string, consumed: number): Promise<{ count: number }>;
  createJobUsage(data: {
    jobId: string;
    materialId: string;
    formatId: string | null;
    width_mm: number | null;
    height_mm: number | null;
    area_m2: number | null;
    length_m: number | null;
    quantityUsed: number;
    unit: string;
    cost: DecimalValue;
  }): Promise<MaterialUsageRecord>;
  aggregateJobUsageTotal(jobId: string): Promise<JobUsageAggregateResult>;
  updateProductionJobActualCost(jobId: string, actualCost: DecimalValue): Promise<ProductionJobRecord | null>;
  updateInventoryAfterConsumption(
    materialId: string,
    remainingQuantity: number,
    unit: string,
    costPerUnit: DecimalValue
  ): Promise<InventoryRecord | null>;
};

export type ConsumeMaterialForProductionJobSuccess = {
  ok: true;
  usage: {
    id: string;
    consumed: number;
    unit: string;
    cost: number;
    remainingInventory: number;
  };
};

export type ConsumeMaterialForProductionJobFailure = {
  ok: false;
  status: number;
  payload: {
    ok: false;
    errors: MaterialConsumptionErrorItem[];
  };
};

export type ConsumeMaterialForProductionJobResult = ConsumeMaterialForProductionJobSuccess | ConsumeMaterialForProductionJobFailure;

export class DuplicateMaterialConsumptionError extends Error {
  constructor() {
    super('Material already consumed for this job');
    this.name = 'DuplicateMaterialConsumptionError';
  }
}

export class ConsumptionFailureError extends Error {
  constructor(
    public readonly status: number,
    public readonly payload: { ok: false; errors: MaterialConsumptionErrorItem[] }
  ) {
    super(payload.errors[0]?.message ?? 'Material consumption failed');
    this.name = 'ConsumptionFailureError';
  }
}

const asNumber = (value: unknown): number | null => {
  if (value === undefined || value === null || value === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const createFailure = (status: number, field: string, message: string): ConsumeMaterialForProductionJobFailure => ({
  ok: false,
  status,
  payload: {
    ok: false,
    errors: [{ field, message }],
  },
});

export async function consumeMaterialForProductionJob(
  input: ConsumeMaterialForProductionJobInput,
  gateway: ProductionJobConsumptionGateway
): Promise<ConsumeMaterialForProductionJobResult> {
  const jobId = String(input.jobId ?? '').trim();
  if (!jobId) {
    return createFailure(400, 'jobId', 'Job ID este obligatoriu');
  }

  const materialId = String(input.materialId ?? '').trim();
  if (!materialId) {
    return createFailure(400, 'materialId', 'Material ID este obligatoriu');
  }

  const requestedQuantity = asNumber(input.quantity);
  if (requestedQuantity !== null && requestedQuantity <= 0) {
    return createFailure(400, 'quantity', 'Cantitatea trebuie să fie pozitivă');
  }

  const job = await gateway.findProductionJobForUpdate(jobId);
  if (!job) {
    return createFailure(404, 'jobId', 'Job-ul nu a fost găsit');
  }

  const material = await gateway.findMaterialForConsumption(materialId);
  if (!material) {
    return createFailure(404, 'material', 'Materialul nu a fost găsit');
  }

  let effectiveWidth: number | null = asNumber(input.width_mm) ?? material.width_mm ?? null;
  let effectiveHeight: number | null = asNumber(input.height_mm) ?? material.height_mm ?? null;
  let effectiveFormatId = typeof input.formatId === 'string' && input.formatId.trim() ? input.formatId.trim() : material.formatId ?? null;

  if (typeof input.formatId === 'string' && input.formatId.trim()) {
    const format = await gateway.findFormatById(input.formatId.trim());
    if (!format) {
      return createFailure(404, 'formatId', 'Formatul nu a fost găsit');
    }

    effectiveFormatId = format.id;
    if (effectiveWidth === null && format.width_mm != null) {
      effectiveWidth = format.width_mm ?? null;
    }
    if (effectiveHeight === null && format.height_mm != null) {
      effectiveHeight = format.height_mm ?? null;
    }
  }

  if (effectiveWidth === null || effectiveWidth <= 0) {
    return createFailure(400, 'width_mm', 'Lățimea este obligatorie');
  }

  if (material.materialType === 'SUPORT_FOI' && (effectiveHeight === null || effectiveHeight <= 0)) {
    return createFailure(400, 'height_mm', 'Înălțimea este obligatorie pentru foi');
  }

  const unit = normalizeMaterialUnit(input.unit ?? material.unit ?? 'unit');
  const computation = calculateMaterialConsumption({
    materialType: material.materialType ?? undefined,
    width_mm: effectiveWidth,
    height_mm: effectiveHeight,
    length_mm: asNumber(input.length_mm) ?? null,
    quantity: requestedQuantity ?? null,
    unit,
    consumptionRate: material.consumptionRate ?? null,
  });

  let consumed = computation.consumed;
  if (requestedQuantity !== null) {
    consumed = requestedQuantity;
  }

  const existingUsage = await gateway.findExistingUsage(jobId, materialId);
  if (existingUsage) {
    return createFailure(409, 'material', 'Material already consumed for this job');
  }

  const inventory = await gateway.getInventoryForMaterial(
    materialId,
    normalizeMaterialUnit(material.unit ?? 'unit'),
    material.purchasePrice ?? 0
  );

  if (!inventory) {
    return createFailure(409, 'inventory', 'Insufficient stock');
  }

  const currentQuantity = Number(inventory.quantity ?? 0);
  if (currentQuantity < consumed) {
    return createFailure(409, 'inventory', 'Insufficient stock');
  }

  await gateway.createStockMovement({
    materialId,
    inventoryItemId: inventory.id,
    direction: 'OUT',
    type: 'PRODUCTION_CONSUMPTION',
    quantity: consumed,
    unit: normalizeMaterialUnit(material.unit ?? 'unit'),
    referenceType: 'production_job',
    referenceId: jobId,
    actorId: input.actorUserId,
    note: 'Production material consumption',
    idempotencyKey: `job-consumption:${jobId}:${materialId}:${consumed}`,
  });

  const inventoryUpdate = await gateway.decrementInventory(materialId, consumed);
  if (inventoryUpdate.count !== 1) {
    return createFailure(409, 'inventory', 'Insufficient stock');
  }

  const materialStockUpdate = await gateway.decrementMaterialStock(materialId, consumed);
  if (materialStockUpdate.count !== 1) {
    return createFailure(409, 'inventory', 'Insufficient stock');
  }

  const costPerUnit = Number(inventory.costPerUnit ?? 0);
  const cost = consumed * costPerUnit;

  let usage: MaterialUsageRecord;
  try {
    usage = await gateway.createJobUsage({
      jobId,
      materialId,
      formatId: effectiveFormatId,
      width_mm: effectiveWidth ?? null,
      height_mm: effectiveHeight ?? null,
      area_m2: computation.area_m2,
      length_m: computation.length_m,
      quantityUsed: consumed,
      unit: computation.unit,
      cost: cost.toFixed(2),
    });
  } catch (error) {
    if (error instanceof DuplicateMaterialConsumptionError) {
      return createFailure(409, 'material', 'Material already consumed for this job');
    }
    throw error;
  }

  const usageTotal = await gateway.aggregateJobUsageTotal(jobId);
  const reconciledActualCost = usageTotal ?? '0';
  await gateway.updateProductionJobActualCost(jobId, reconciledActualCost);

  const updatedInventory = await gateway.updateInventoryAfterConsumption(
    materialId,
    currentQuantity - consumed,
    normalizeMaterialUnit(material.unit ?? 'unit'),
    inventory.costPerUnit ?? '0'
  );

  return {
    ok: true,
    usage: {
      id: usage.id,
      consumed,
      unit: computation.unit,
      cost: Number(Number(cost).toFixed(2)),
      remainingInventory: Number(updatedInventory ? updatedInventory.quantity : currentQuantity - consumed),
    },
  };
}
