import { describe, expect, it, vi } from 'vitest';

import { consumeMaterialForProductionJob } from '@/modules/materials/application/consumeMaterialForProductionJob';
import { createProductionJobConsumptionGateway } from '@/modules/materials/infrastructure/prismaProductionJobConsumptionGateway';

describe('inventory integrity and stock ledger invariants', () => {
  it('locks material and inventory rows before stock validation', async () => {
    const queryRaw = vi.fn();
    const inventoryFindUnique = vi.fn().mockResolvedValue({
      id: 'inv-1',
      materialId: 'mat-1',
      quantity: 12,
      unit: 'unit',
      costPerUnit: '5.00',
    });
    const tx = {
      $queryRaw: queryRaw,
      inventoryItem: {
        findUnique: inventoryFindUnique,
        upsert: vi.fn().mockResolvedValue({
          id: 'inv-1',
          materialId: 'mat-1',
          quantity: 12,
          unit: 'unit',
          costPerUnit: '5.00',
        }),
      },
      material: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'mat-1',
          stock: 12,
          unit: 'unit',
          purchasePrice: '5.00',
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      productionJob: {
        findUnique: vi.fn().mockResolvedValue({ id: 'job-1', actualCost: '0.00' }),
      },
      format: { findUnique: vi.fn().mockResolvedValue(null) },
      jobMaterialUsage: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'usage-1', materialId: 'mat-1', jobId: 'job-1', quantityUsed: 2, unit: 'unit', cost: '10.00' }),
        aggregate: vi.fn().mockResolvedValue({ _sum: { cost: '10.00' } }),
      },
      stockMovement: {
        create: vi.fn().mockResolvedValue({ id: 'movement-1' }),
      },
    } as Parameters<typeof createProductionJobConsumptionGateway>[0];

    const gateway = createProductionJobConsumptionGateway(tx);

    queryRaw.mockResolvedValueOnce([{ id: 'mat-1', stock: 12, unit: 'unit' }]);
    queryRaw.mockResolvedValueOnce([{ id: 'inv-1', materialId: 'mat-1', quantity: 12, unit: 'unit', costPerUnit: '5.00' }]);

    const result = await gateway.getInventoryForMaterial('mat-1', 'unit', '5.00');

    expect(result).toMatchObject({ materialId: 'mat-1', quantity: 12 });
    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(String(queryRaw.mock.calls[0][0])).toContain('FOR UPDATE');
    expect(String(queryRaw.mock.calls[1][0])).toContain('FOR UPDATE');
  });

  it('propagates a failed stock movement ledger write so the transaction rolls back', async () => {
    const gateway: Parameters<typeof consumeMaterialForProductionJob>[1] = {
      findProductionJobForUpdate: vi.fn().mockResolvedValue({ id: 'job-1', actualCost: '0.00' }),
      findMaterialForConsumption: vi.fn().mockResolvedValue({
        id: 'mat-1',
        name: 'Paper',
        materialType: 'CONSUMABIL',
        unit: 'unit',
        purchasePrice: '5.00',
        width_mm: null,
        height_mm: null,
        formatId: null,
        format: null,
        consumptionRate: null,
      }),
      findFormatById: vi.fn().mockResolvedValue(null),
      findExistingUsage: vi.fn().mockResolvedValue(null),
      getInventoryForMaterial: vi.fn().mockResolvedValue({
        id: 'inv-1',
        materialId: 'mat-1',
        quantity: 12,
        unit: 'unit',
        costPerUnit: '5.00',
      }),
      createStockMovement: vi.fn().mockRejectedValue(new Error('ledger failed')),
      decrementInventory: vi.fn().mockResolvedValue({ count: 1 }),
      decrementMaterialStock: vi.fn().mockResolvedValue({ count: 1 }),
      createJobUsage: vi.fn().mockResolvedValue({ id: 'usage-1', materialId: 'mat-1', jobId: 'job-1', quantityUsed: 2, unit: 'unit', cost: '10.00' }),
      aggregateJobUsageTotal: vi.fn().mockResolvedValue('10.00'),
      updateProductionJobActualCost: vi.fn().mockResolvedValue({ id: 'job-1', actualCost: '10.00' }),
      updateInventoryAfterConsumption: vi.fn().mockResolvedValue({ id: 'inv-1', materialId: 'mat-1', quantity: 10, unit: 'unit', costPerUnit: '5.00' }),
    };

    await expect(
      consumeMaterialForProductionJob(
        {
          jobId: 'job-1',
          materialId: 'mat-1',
          width_mm: 100,
          quantity: 2,
          unit: 'unit',
          actorUserId: 'user-1',
        },
        gateway
      )
    ).rejects.toThrow('ledger failed');
  });
});
