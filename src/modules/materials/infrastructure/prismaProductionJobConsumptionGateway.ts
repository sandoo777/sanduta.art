import { Prisma } from '@prisma/client';

import { prisma } from '@/lib/prisma';
import { createStockMovementRecord } from '@/lib/stock-movements';
import { normalizeMaterialUnit } from '@/modules/materials/inventory';
import {
  DuplicateMaterialConsumptionError,
  type DecimalValue,
  type ProductionJobConsumptionGateway,
} from '@/modules/materials/application/consumeMaterialForProductionJob';

type PrismaTransaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export function createProductionJobConsumptionGateway(
  tx: PrismaTransaction
): ProductionJobConsumptionGateway {
  return {
    async findProductionJobForUpdate(jobId: string) {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM "production_jobs"
        WHERE id = ${jobId}
        FOR UPDATE
      `;

      return tx.productionJob.findUnique({ where: { id: jobId } });
    },

    async findMaterialForConsumption(materialId: string) {
      return tx.material.findUnique({
        where: { id: materialId },
        include: { format: true },
      });
    },

    async findFormatById(formatId: string) {
      return tx.format.findUnique({ where: { id: formatId } });
    },

    async findExistingUsage(jobId: string, materialId: string) {
      return tx.jobMaterialUsage.findFirst({
        where: { jobId, materialId },
        select: { id: true },
      });
    },

    async getInventoryForMaterial(materialId: string, fallbackUnit: string, purchasePrice: DecimalValue) {
      const materialRows = await tx.$queryRaw<Array<{ id: string; stock: number; unit: string }>>`
        SELECT id, stock, unit
        FROM "materials"
        WHERE id = ${materialId}
        FOR UPDATE
      `;

      if (materialRows.length === 0) {
        return null;
      }

      const inventoryRows = await tx.$queryRaw<Array<{ id: string; materialId: string; quantity: number; unit: string; costPerUnit: string | number | null }>>`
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
            unit: normalizeMaterialUnit(fallbackUnit),
            costPerUnit: new Prisma.Decimal(String(Number(purchasePrice ?? 0))),
          },
        });
      }

      const inventory = inventoryRows[0];
      return {
        id: inventory.id,
        materialId: inventory.materialId,
        quantity: Number(inventory.quantity ?? 0),
        unit: normalizeMaterialUnit(inventory.unit ?? fallbackUnit),
        costPerUnit: inventory.costPerUnit ?? '0',
      };
    },

    async createStockMovement(input) {
      return createStockMovementRecord(input, tx as Parameters<typeof createStockMovementRecord>[1]);
    },

    async decrementInventory(materialId: string, consumed: number) {
      return tx.inventoryItem.updateMany({
        where: { materialId, quantity: { gte: consumed } },
        data: { quantity: { decrement: consumed } },
      });
    },

    async decrementMaterialStock(materialId: string, consumed: number) {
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
            cost: new Prisma.Decimal(String(Number(data.cost))),
          },
        });
      } catch (error) {
        const prismaError = error as { code?: string };
        if (prismaError.code === 'P2002' || prismaError.code === '23505') {
          throw new DuplicateMaterialConsumptionError();
        }
        throw error;
      }
    },

    async aggregateJobUsageTotal(jobId: string) {
      const total = await tx.jobMaterialUsage.aggregate({
        where: { jobId },
        _sum: { cost: true },
      });

      return total?._sum?.cost ?? '0';
    },

    async updateProductionJobActualCost(jobId: string, actualCost: DecimalValue) {
      return tx.productionJob.update({
        where: { id: jobId },
        data: { actualCost: new Prisma.Decimal(String(Number(actualCost))), },
      });
    },

    async updateInventoryAfterConsumption(materialId: string, remainingQuantity: number, unit: string, costPerUnit: DecimalValue) {
      return tx.inventoryItem.update({
        where: { materialId },
        data: {
          quantity: remainingQuantity,
          unit: normalizeMaterialUnit(unit),
          costPerUnit: new Prisma.Decimal(String(Number(costPerUnit ?? 0))),
        },
      });
    },
  };
}
