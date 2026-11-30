import { describe, expect, it, vi } from 'vitest';

import {
  transitionProductionJobStatus,
  type ProductionJobLifecycleGateway,
} from '@/modules/production/application/transitionProductionJobStatus';

function createGateway(overrides: Partial<ProductionJobLifecycleGateway> = {}): ProductionJobLifecycleGateway {
  return {
    findJobForTransition: vi.fn().mockResolvedValue({
      id: 'job-1',
      status: 'PENDING',
      machineId: 'machine-1',
      printMethodId: 'method-1',
      materialId: 'material-1',
      assignedToId: null,
      quantity: 10,
      startedAt: null,
      completedAt: null,
    }),
    findUserById: vi.fn().mockResolvedValue({ id: 'user-1', role: 'OPERATOR' }),
    findMachineById: vi.fn().mockResolvedValue({
      id: 'machine-1',
      name: 'Machine 1',
      active: true,
      status: 'AVAILABLE',
      compatiblePrintMethodIds: ['method-1'],
    }),
    findPrintMethodById: vi.fn().mockResolvedValue({
      id: 'method-1',
      name: 'UV Print',
      active: true,
      isOutsourced: false,
      costFurnizorPerM2: null,
      costFurnizorPerUnit: null,
      markup: null,
    }),
    getCompatibleMaterials: vi.fn().mockResolvedValue([{ id: 'material-1' }]),
    updateProductionJobStatus: vi.fn().mockResolvedValue({
      id: 'job-1',
      status: 'IN_PROGRESS',
      startedAt: new Date('2025-01-01T00:00:00Z'),
    }),
    releaseMachine: vi.fn().mockResolvedValue(undefined),
    reserveMachine: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('transitionProductionJobStatus', () => {
  it('allows a valid transition and updates the job status', async () => {
    const gateway = createGateway();

    const result = await transitionProductionJobStatus({
      jobId: 'job-1',
      nextStatus: 'IN_PROGRESS',
      actorUserId: 'user-1',
    }, gateway);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      expect.fail(`result should be ok, got ${result.status}: ${result.error}`);
    }
    expect(result.job.status).toBe('IN_PROGRESS');
    expect(gateway.updateProductionJobStatus).toHaveBeenCalledWith('job-1', expect.objectContaining({
      status: 'IN_PROGRESS',
    }));
  });

  it('rejects an illegal status transition', async () => {
    const gateway = createGateway({
      findJobForTransition: vi.fn().mockResolvedValue({
        id: 'job-1',
        status: 'COMPLETED',
        machineId: null,
        printMethodId: 'method-1',
        materialId: 'material-1',
        assignedToId: null,
        quantity: 10,
        startedAt: new Date('2025-01-01T00:00:00Z'),
        completedAt: new Date('2025-01-01T00:30:00Z'),
      }),
    });

    const result = await transitionProductionJobStatus({
      jobId: 'job-1',
      nextStatus: 'PENDING',
      actorUserId: 'user-1',
    }, gateway);

    expect(result.ok).toBe(false);
    if (result.ok) {
      expect.fail('result should be a failure');
    }
    expect(result.status).toBe(400);
    expect(result.error).toContain('Invalid status transition');
  });
});
