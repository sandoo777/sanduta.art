import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MaterialType, MaterialUnit, PurchaseOrderStatus } from '@prisma/client';
import { createIntegrationPrismaClient } from '@/test/integration-prisma';
import { receivePurchaseOrder } from '@/modules/purchasing/application/receivePurchaseOrder';
import { createPurchaseOrderReceivingGateway } from '@/modules/purchasing/infrastructure/prismaPurchaseOrderReceivingGateway';

const describeIfDatabase = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeIfDatabase('purchase-order receiving against PostgreSQL', () => {
  let client: ReturnType<typeof createIntegrationPrismaClient>;

  beforeAll(() => {
    client = createIntegrationPrismaClient();
  });

  afterAll(async () => {
    await client.close();
  });

  async function createPurchaseReceiptFixture() {
    const ts = Date.now();

    const category = await client.prisma.materialCategory.create({
      data: {
        name: `po-receive-${ts}`,
      },
    });

    const material = await client.prisma.material.create({
      data: {
        name: `PO Receive Material ${ts}`,
        categoryId: category.id,
        materialType: MaterialType.CONSUMABIL,
        unit: MaterialUnit.pcs,
        stock: 0,
        wastePercent: 0,
        purchasePrice: '10.00',
        salePrice: '12.00',
        salePriceMode: 'amount',
      },
    });

    const supplier = await client.prisma.supplier.create({
      data: {
        name: `Supplier ${ts}`,
        defaultCurrency: 'MDL',
      },
    });

    const purchaseOrder = await client.prisma.purchaseOrder.create({
      data: {
        supplierId: supplier.id,
        status: PurchaseOrderStatus.SENT,
        currency: 'MDL',
        totalCost: '0.00',
        lines: {
          create: [
            {
              materialId: material.id,
              quantity: 25,
              unit: 'pcs',
              unitCost: '10.00',
              lineTotal: '250.00',
            },
          ],
        },
      },
    });

    return { category, material, supplier, purchaseOrder };
  }

  it('increments inventory atomically and writes the stock movement ledger for a valid receipt', async () => {
    const { material, purchaseOrder } = await createPurchaseReceiptFixture();

    const result = await receivePurchaseOrder(
      {
        purchaseOrderId: purchaseOrder.id,
        receivedQuantities: [{ materialId: material.id, quantity: 5, unit: 'pcs' }],
        actorUserId: 'db-user-purchasing',
      },
      createPurchaseOrderReceivingGateway(client.prisma),
    );

    expect(result.ok).toBe(true);

    const updatedPurchaseOrder = await client.prisma.purchaseOrder.findUnique({ where: { id: purchaseOrder.id } });
    const inventoryItem = await client.prisma.inventoryItem.findUnique({ where: { materialId: material.id } });
    const movement = await client.prisma.stockMovement.findFirst({
      where: {
        materialId: material.id,
        referenceId: purchaseOrder.id,
        type: 'PURCHASE_RECEIPT',
      },
    });

    expect(updatedPurchaseOrder?.status).toBe(PurchaseOrderStatus.RECEIVED);
    expect(Number(inventoryItem?.quantity ?? 0)).toBe(5);
    expect(movement?.direction).toBe('IN');
    expect(movement?.quantity).toBe(5);
    expect(movement?.unit).toBe('pcs');
    expect(movement?.inventoryItemId).toBe(inventoryItem?.id);
  });

  it('rolls back the receipt if the database transaction fails before commit', async () => {
    const { material, purchaseOrder } = await createPurchaseReceiptFixture();

    await expect(
      client.prisma.$transaction(async (tx) => {
        await tx.inventoryItem.upsert({
          where: { materialId: material.id },
          update: { quantity: { increment: 4 } },
          create: {
            materialId: material.id,
            quantity: 4,
            unit: 'pcs',
            costPerUnit: '10.00',
          },
        });

        await tx.stockMovement.create({
          data: {
            materialId: material.id,
            inventoryItemId: null,
            direction: 'IN',
            type: 'PURCHASE_RECEIPT',
            quantity: 4,
            unit: 'pcs',
            referenceType: 'purchase_order',
            referenceId: purchaseOrder.id,
            actorId: 'db-user-purchasing',
            idempotencyKey: `po-receipt-rollback:${purchaseOrder.id}:${material.id}:4`,
            note: 'rollback test',
          },
        });

        throw new Error('forced rollback');
      }),
    ).rejects.toThrow('forced rollback');

    const inventoryItem = await client.prisma.inventoryItem.findUnique({ where: { materialId: material.id } });
    const movement = await client.prisma.stockMovement.findFirst({
      where: {
        materialId: material.id,
        referenceId: purchaseOrder.id,
        type: 'PURCHASE_RECEIPT',
      },
    });

    expect(inventoryItem).toBeNull();
    expect(movement).toBeNull();
  });

  it('does not allow duplicate concurrent receipts to double-count inventory', async () => {
    const { material, purchaseOrder } = await createPurchaseReceiptFixture();
    const input = {
      purchaseOrderId: purchaseOrder.id,
      receivedQuantities: [{ materialId: material.id, quantity: 5, unit: 'pcs' }],
      actorUserId: 'db-user-purchasing',
    };

    const results = await Promise.allSettled([
      receivePurchaseOrder(input, createPurchaseOrderReceivingGateway(client.prisma)),
      receivePurchaseOrder(input, createPurchaseOrderReceivingGateway(client.prisma)),
    ]);

    const successful = results.filter((result) => result.status === 'fulfilled' && result.value.ok);
    const finalInventory = await client.prisma.inventoryItem.findUnique({ where: { materialId: material.id } });
    const movements = await client.prisma.stockMovement.findMany({
      where: {
        materialId: material.id,
        referenceId: purchaseOrder.id,
        type: 'PURCHASE_RECEIPT',
      },
    });

    expect(successful.length).toBeGreaterThanOrEqual(1);
    expect(successful.length).toBeLessThanOrEqual(2);
    expect(Number(finalInventory?.quantity ?? 0)).toBe(5);
    expect(movements.length).toBe(1);
  });
});
