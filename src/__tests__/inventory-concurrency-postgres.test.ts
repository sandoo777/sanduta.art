import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MaterialType, MaterialUnit } from '@prisma/client';
import { createIntegrationPrismaClient } from '@/test/integration-prisma';
import { consumeMaterialForProductionJob } from '@/modules/materials/application/consumeMaterialForProductionJob';
import { createProductionJobConsumptionGateway } from '@/modules/materials/infrastructure/prismaProductionJobConsumptionGateway';

const describeIfDatabase = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeIfDatabase('inventory material consumption against PostgreSQL', () => {
  let client: ReturnType<typeof createIntegrationPrismaClient>;

  beforeAll(() => {
    client = createIntegrationPrismaClient();
  });

  afterAll(async () => {
    await client.close();
  });

  it('consumes stock atomically and records the ledger through the same row locks', async () => {
    const ts = Date.now();
    const category = await client.prisma.materialCategory.create({
      data: {
        name: `material-db-${ts}`,
      },
    });

    const material = await client.prisma.material.create({
      data: {
        name: `Inventory Test Material ${ts}`,
        categoryId: category.id,
        materialType: MaterialType.CONSUMABIL,
        unit: MaterialUnit.pcs,
        purchasePrice: '10.00',
        salePrice: '12.00',
        salePriceMode: 'amount',
        stock: 5,
        wastePercent: 0,
      },
    });

    await client.prisma.inventoryItem.upsert({
      where: { materialId: material.id },
      update: {
        quantity: 5,
        unit: 'pcs',
        costPerUnit: '10.00',
      },
      create: {
        materialId: material.id,
        quantity: 5,
        unit: 'pcs',
        costPerUnit: '10.00',
      },
    });

    const order = await client.prisma.order.create({
      data: {
        customerName: 'Inventory DB Tester',
        customerEmail: 'inventory-db@test.local',
        status: 'PENDING',
        totalPrice: '0.00',
      },
    });

    const job = await client.prisma.productionJob.create({
      data: {
        orderId: order.id,
        name: `job-${ts}`,
        status: 'PENDING',
        quantity: '1',
      },
    });

    const result = await client.prisma.$transaction(async (tx) => {
      const gateway = createProductionJobConsumptionGateway(tx);
      return consumeMaterialForProductionJob(
        {
          jobId: job.id,
          materialId: material.id,
          width_mm: 100,
          quantity: 2,
          unit: 'pcs',
          actorUserId: 'db-user-1',
        },
        gateway
      );
    });

    expect(result.ok).toBe(true);

    const updatedMaterial = await client.prisma.material.findUnique({ where: { id: material.id } });
    const updatedInventory = await client.prisma.inventoryItem.findUnique({ where: { materialId: material.id } });
    const jobUsage = await client.prisma.jobMaterialUsage.findUnique({
      where: {
        jobId_materialId: {
          jobId: job.id,
          materialId: material.id,
        },
      },
    });
    const movement = await client.prisma.stockMovement.findFirst({
      where: {
        materialId: material.id,
        referenceId: job.id,
        type: 'PRODUCTION_CONSUMPTION',
      },
    });

    expect(Number(updatedMaterial?.stock ?? 0)).toBe(3);
    expect(Number(updatedInventory?.quantity ?? 0)).toBe(3);
    expect(jobUsage?.quantityUsed).toBe(2);
    expect(movement?.quantity).toBe(2);
    expect(Number((await client.prisma.productionJob.findUnique({ where: { id: job.id } }))?.actualCost ?? 0)).toBeGreaterThan(0);
  });
});
