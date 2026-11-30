"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createProductionJobConsumptionGateway = createProductionJobConsumptionGateway;
const client_1 = require("@prisma/client");
const stock_movements_1 = require("@/lib/stock-movements");
const inventory_1 = require("@/modules/materials/inventory");
const consumeMaterialForProductionJob_1 = require("@/modules/materials/application/consumeMaterialForProductionJob");
function createProductionJobConsumptionGateway(tx) {
    return {
        async findProductionJobForUpdate(jobId) {
            await tx.$queryRaw `
        SELECT id
        FROM "production_jobs"
        WHERE id = ${jobId}
        FOR UPDATE
      `;
            return tx.productionJob.findUnique({ where: { id: jobId } });
        },
        async findMaterialForConsumption(materialId) {
            return tx.material.findUnique({
                where: { id: materialId },
                include: { format: true },
            });
        },
        async findFormatById(formatId) {
            return tx.format.findUnique({ where: { id: formatId } });
        },
        async findExistingUsage(jobId, materialId) {
            return tx.jobMaterialUsage.findFirst({
                where: { jobId, materialId },
                select: { id: true },
            });
        },
        async getInventoryForMaterial(materialId, fallbackUnit, purchasePrice) {
            const materialRows = await tx.$queryRaw `
        SELECT id, stock, unit
        FROM "materials"
        WHERE id = ${materialId}
        FOR UPDATE
      `;
            if (materialRows.length === 0) {
                return null;
            }
            const inventoryRows = await tx.$queryRaw `
        SELECT id, "materialId", quantity, unit, "costPerUnit"
        FROM "inventory_items"
        WHERE "materialId" = ${materialId}
        FOR UPDATE
      `;
            if (inventoryRows.length === 0) {
                return tx.inventoryItem.upsert({
                    where: { materialId },
                    update: {},
                    create: {
                        materialId,
                        quantity: 0,
                        unit: (0, inventory_1.normalizeMaterialUnit)(fallbackUnit),
                        costPerUnit: new client_1.Prisma.Decimal(String(Number(purchasePrice ?? 0))),
                    },
                });
            }
            const inventory = inventoryRows[0];
            return {
                id: inventory.id,
                materialId: inventory.materialId,
                quantity: Number(inventory.quantity ?? 0),
                unit: (0, inventory_1.normalizeMaterialUnit)(inventory.unit ?? fallbackUnit),
                costPerUnit: inventory.costPerUnit ?? '0',
            };
        },
        async createStockMovement(input) {
            return (0, stock_movements_1.createStockMovementRecord)(input, tx);
        },
        async decrementInventory(materialId, consumed) {
            return tx.inventoryItem.updateMany({
                where: { materialId, quantity: { gte: consumed } },
                data: { quantity: { decrement: consumed } },
            });
        },
        async decrementMaterialStock(materialId, consumed) {
            return tx.material.updateMany({
                where: { id: materialId, stock: { gte: consumed } },
                data: { stock: { decrement: consumed } },
            });
        },
        async createJobUsage(data) {
            try {
                return await tx.jobMaterialUsage.create({
                    data: {
                        jobId: data.jobId,
                        materialId: data.materialId,
                        formatId: data.formatId,
                        width_mm: data.width_mm,
                        height_mm: data.height_mm,
                        area_m2: data.area_m2,
                        length_m: data.length_m,
                        quantityUsed: data.quantityUsed,
                        unit: data.unit,
                        cost: new client_1.Prisma.Decimal(String(Number(data.cost))),
                    },
                });
            }
            catch (error) {
                const prismaError = error;
                if (prismaError.code === 'P2002' || prismaError.code === '23505') {
                    throw new consumeMaterialForProductionJob_1.DuplicateMaterialConsumptionError();
                }
                throw error;
            }
        },
        async aggregateJobUsageTotal(jobId) {
            const total = await tx.jobMaterialUsage.aggregate({
                where: { jobId },
                _sum: { cost: true },
            });
            return total?._sum?.cost ?? '0';
        },
        async updateProductionJobActualCost(jobId, actualCost) {
            return tx.productionJob.update({
                where: { id: jobId },
                data: { actualCost: new client_1.Prisma.Decimal(String(Number(actualCost))), },
            });
        },
        async updateInventoryAfterConsumption(materialId, remainingQuantity, unit, costPerUnit) {
            return tx.inventoryItem.update({
                where: { materialId },
                data: {
                    quantity: remainingQuantity,
                    unit: (0, inventory_1.normalizeMaterialUnit)(unit),
                    costPerUnit: new client_1.Prisma.Decimal(String(Number(costPerUnit ?? 0))),
                },
            });
        },
    };
}
