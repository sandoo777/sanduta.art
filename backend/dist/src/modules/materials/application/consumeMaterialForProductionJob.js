"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConsumptionFailureError = exports.DuplicateMaterialConsumptionError = void 0;
exports.consumeMaterialForProductionJob = consumeMaterialForProductionJob;
const inventory_1 = require("@/modules/materials/inventory");
class DuplicateMaterialConsumptionError extends Error {
    constructor() {
        super('Material already consumed for this job');
        this.name = 'DuplicateMaterialConsumptionError';
    }
}
exports.DuplicateMaterialConsumptionError = DuplicateMaterialConsumptionError;
class ConsumptionFailureError extends Error {
    status;
    payload;
    constructor(status, payload) {
        super(payload.errors[0]?.message ?? 'Material consumption failed');
        this.status = status;
        this.payload = payload;
        this.name = 'ConsumptionFailureError';
    }
}
exports.ConsumptionFailureError = ConsumptionFailureError;
const asNumber = (value) => {
    if (value === undefined || value === null || value === '') {
        return null;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};
const createFailure = (status, field, message) => ({
    ok: false,
    status,
    payload: {
        ok: false,
        errors: [{ field, message }],
    },
});
async function consumeMaterialForProductionJob(input, gateway) {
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
    let effectiveWidth = asNumber(input.width_mm) ?? material.width_mm ?? null;
    let effectiveHeight = asNumber(input.height_mm) ?? material.height_mm ?? null;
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
    const unit = (0, inventory_1.normalizeMaterialUnit)(input.unit ?? material.unit ?? 'unit');
    const computation = (0, inventory_1.calculateMaterialConsumption)({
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
    const inventory = await gateway.getInventoryForMaterial(materialId, (0, inventory_1.normalizeMaterialUnit)(material.unit ?? 'unit'), material.purchasePrice ?? 0);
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
        unit: (0, inventory_1.normalizeMaterialUnit)(material.unit ?? 'unit'),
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
    let usage;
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
    }
    catch (error) {
        if (error instanceof DuplicateMaterialConsumptionError) {
            return createFailure(409, 'material', 'Material already consumed for this job');
        }
        throw error;
    }
    const usageTotal = await gateway.aggregateJobUsageTotal(jobId);
    const reconciledActualCost = usageTotal ?? '0';
    await gateway.updateProductionJobActualCost(jobId, reconciledActualCost);
    const updatedInventory = await gateway.updateInventoryAfterConsumption(materialId, currentQuantity - consumed, (0, inventory_1.normalizeMaterialUnit)(material.unit ?? 'unit'), inventory.costPerUnit ?? '0');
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
