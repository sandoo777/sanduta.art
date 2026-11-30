import { describe, expect, it, vi } from 'vitest';

import {
  consumeMaterialForProductionJob,
  type ConsumeMaterialForProductionJobInput,
} from '@/modules/materials/application/consumeMaterialForProductionJob';
import type { ProductionJobConsumptionGateway } from '@/modules/materials/application/consumeMaterialForProductionJob';

function createGateway(overrides: Partial<ProductionJobConsumptionGateway> = {}): ProductionJobConsumptionGateway {
  return {
    findProductionJobForUpdate: vi.fn().mockResolvedValue({ id: 'job-1' }),
    findMaterialForConsumption: vi.fn().mockResolvedValue({
      id: 'mat-1',
      name: 'Paper',
      materialType: 'CONSUMABIL',
      unit: 'unit',
      purchasePrice: 10,
      width_mm: null,
      height_mm: null,
      formatId: null,
      format: null,
      consumptionRate: null,
      stock: 0,
    }),
    findFormatById: vi.fn().mockResolvedValue(null),
    findExistingUsage: vi.fn().mockResolvedValue(null),
    getInventoryForMaterial: vi.fn().mockResolvedValue({
      id: 'inv-1',
      materialId: 'mat-1',
      quantity: 10,
      unit: 'unit',
      costPerUnit: '5.00',
    }),
    createStockMovement: vi.fn().mockResolvedValue({ id: 'movement-1' }),
    decrementInventory: vi.fn().mockResolvedValue({ count: 1 }),
    decrementMaterialStock: vi.fn().mockResolvedValue({ count: 1 }),
    createJobUsage: vi.fn().mockResolvedValue({
      id: 'usage-1',
      materialId: 'mat-1',
      jobId: 'job-1',
      quantityUsed: 2,
      unit: 'unit',
      cost: '20.00',
      area_m2: null,
      length_m: null,
    }),
    aggregateJobUsageTotal: vi.fn().mockResolvedValue('20.00'),
    updateProductionJobActualCost: vi.fn().mockResolvedValue({ id: 'job-1', actualCost: '20.00' }),
    updateInventoryAfterConsumption: vi.fn().mockResolvedValue({
      id: 'inv-1',
      materialId: 'mat-1',
      quantity: 8,
      unit: 'unit',
      costPerUnit: '5.00',
    }),
    ...overrides,
  };
}

describe('consumeMaterialForProductionJob', () => {
  it('rejects duplicate consumption for the same job and material', async () => {
    const input: ConsumeMaterialForProductionJobInput = {
      jobId: 'job-1',
      materialId: 'mat-1',
      width_mm: 100,
      quantity: 2,
      unit: 'unit',
      actorUserId: 'user-1',
    };

    const gateway = createGateway({
      findExistingUsage: vi.fn().mockResolvedValue({ id: 'usage-existing' }),
    });

    const result = await consumeMaterialForProductionJob(input, gateway);

    if (result.ok) {
      expect.fail('result should be a failure');
    }

    expect(result.status).toBe(409);
    expect(result.payload).toMatchObject({
      ok: false,
      errors: [{ field: 'material', message: 'Material already consumed for this job' }],
    });
  });
});
