import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  createErrorResponse: vi.fn(),
  logApiError: vi.fn(),
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
  txProductionJobFindUnique: vi.fn(),
  txProductionJobUpdate: vi.fn(),
  txMaterialFindUnique: vi.fn(),
  txFormatFindUnique: vi.fn(),
  txInventoryUpsert: vi.fn(),
  txInventoryUpdate: vi.fn(),
  txInventoryUpdateMany: vi.fn(),
  txMaterialUpdateMany: vi.fn(),
  txJobUsageCreate: vi.fn(),
  txJobUsageAggregate: vi.fn(),
  txJobUsageFindFirst: vi.fn(),
  prismaTransaction: vi.fn(),
}));

vi.mock('@/lib/auth-helpers', () => ({
  requireRole: mocks.requireRole.mockResolvedValue({
    user: { id: 'user-1', role: 'ADMIN', email: 'admin@test.local' },
    error: null,
  }),
}));

vi.mock('@/lib/logger', () => ({
  createErrorResponse: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  logApiError: mocks.logApiError,
  logger: mocks.logger,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    $transaction: mocks.prismaTransaction,
    productionJob: { findUnique: mocks.txProductionJobFindUnique },
    material: {
      findUnique: mocks.txMaterialFindUnique,
      updateMany: mocks.txMaterialUpdateMany,
    },
    format: { findUnique: mocks.txFormatFindUnique },
    inventoryItem: {
      upsert: mocks.txInventoryUpsert,
      updateMany: mocks.txInventoryUpdateMany,
      update: mocks.txInventoryUpdate,
    },
    jobMaterialUsage: {
      create: mocks.txJobUsageCreate,
      aggregate: mocks.txJobUsageAggregate,
      findFirst: mocks.txJobUsageFindFirst,
    },
  },
}));

vi.mock('@/modules/materials/inventory', () => ({
  calculateMaterialConsumption: vi.fn((input: Record<string, unknown>) => {
    const quantity = Number(input.quantity ?? 0);
    const consumed = quantity > 0 ? quantity : 2;
    return {
      consumed,
      unit: 'unit',
      area_m2: null,
      length_m: null,
    };
  }),
  normalizeMaterialUnit: vi.fn((value?: string | null) => value ?? 'unit'),
  toAreaM2: vi.fn(),
}));

import { POST } from '@/app/api/jobs/[jobId]/consume-material/route';
import { prisma } from '@/lib/prisma';

function makeRequest(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/jobs/job-1/consume-material', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('POST /api/jobs/[jobId]/consume-material', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.txProductionJobFindUnique.mockReset();
    mocks.txProductionJobUpdate.mockReset();
    mocks.txMaterialFindUnique.mockReset();
    mocks.txFormatFindUnique.mockReset();
    mocks.txInventoryUpsert.mockReset();
    mocks.txInventoryUpdate.mockReset();
    mocks.txInventoryUpdateMany.mockReset();
    mocks.txMaterialUpdateMany.mockReset();
    mocks.txJobUsageCreate.mockReset();
    mocks.txJobUsageAggregate.mockReset();
    mocks.txJobUsageFindFirst.mockReset();
    mocks.prismaTransaction.mockReset();
  });

  it('updates ProductionJob.actualCost from the persisted JobMaterialUsage total after a successful consumption', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 'job-1' }])
        .mockResolvedValueOnce([{ id: 'mat-1', stock: 10, unit: 'unit' }])
        .mockResolvedValueOnce([]),
      productionJob: {
        findUnique: mocks.txProductionJobFindUnique,
        update: mocks.txProductionJobUpdate,
      },
      material: {
        findUnique: mocks.txMaterialFindUnique,
        updateMany: mocks.txMaterialUpdateMany,
      },
      format: { findUnique: mocks.txFormatFindUnique },
      inventoryItem: {
        upsert: mocks.txInventoryUpsert,
        updateMany: mocks.txInventoryUpdateMany,
        update: mocks.txInventoryUpdate,
      },
      jobMaterialUsage: {
        create: mocks.txJobUsageCreate,
        aggregate: mocks.txJobUsageAggregate,
        findFirst: mocks.txJobUsageFindFirst,
      },
    } as any;

    mocks.txProductionJobFindUnique.mockResolvedValue({ id: 'job-1' });
    mocks.txMaterialFindUnique.mockResolvedValue({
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
    });
    mocks.txInventoryUpsert.mockResolvedValue({
      materialId: 'mat-1',
      quantity: 10,
      costPerUnit: new Prisma.Decimal('5'),
    });
    mocks.txInventoryUpdateMany.mockResolvedValue({ count: 1 });
    mocks.txMaterialUpdateMany.mockResolvedValue({ count: 1 });
    mocks.txInventoryUpdate.mockResolvedValue({
      materialId: 'mat-1',
      quantity: 8,
    });
    mocks.txJobUsageFindFirst.mockResolvedValue(null);
    mocks.txJobUsageCreate.mockResolvedValue({
      id: 'usage-1',
      cost: new Prisma.Decimal('10'),
    });
    mocks.txJobUsageAggregate.mockResolvedValue({
      _sum: { cost: new Prisma.Decimal('10') },
    });
    mocks.txProductionJobUpdate.mockResolvedValue({ id: 'job-1', actualCost: new Prisma.Decimal('10') });

    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    const response = await POST(makeRequest({ materialId: 'mat-1', width_mm: 100, quantity: 2, unit: 'unit' }), { params: Promise.resolve({ jobId: 'job-1' }) } as any);
    const json = await response.json();

    expect(json.ok).toBe(true);
    expect(mocks.txProductionJobUpdate).toHaveBeenCalledTimes(1);
    expect(mocks.txProductionJobUpdate.mock.calls[0][0].data.actualCost.toString()).toBe('10');
  });

  it('recalculates the total actualCost from persisted JobMaterialUsage entries instead of incrementing the previous value', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 'job-1' }])
        .mockResolvedValueOnce([{ id: 'mat-1', stock: 20, unit: 'unit' }])
        .mockResolvedValueOnce([]),
      productionJob: {
        findUnique: mocks.txProductionJobFindUnique,
        update: mocks.txProductionJobUpdate,
      },
      material: {
        findUnique: mocks.txMaterialFindUnique,
        updateMany: mocks.txMaterialUpdateMany,
      },
      format: { findUnique: mocks.txFormatFindUnique },
      inventoryItem: {
        upsert: mocks.txInventoryUpsert,
        updateMany: mocks.txInventoryUpdateMany,
        update: mocks.txInventoryUpdate,
      },
      jobMaterialUsage: {
        create: mocks.txJobUsageCreate,
        aggregate: mocks.txJobUsageAggregate,
        findFirst: mocks.txJobUsageFindFirst,
      },
    } as any;

    mocks.txProductionJobFindUnique.mockResolvedValue({ id: 'job-1' });
    mocks.txMaterialFindUnique.mockResolvedValue({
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
    });
    mocks.txInventoryUpsert.mockResolvedValue({
      materialId: 'mat-1',
      quantity: 20,
      costPerUnit: new Prisma.Decimal('5'),
    });
    mocks.txInventoryUpdateMany.mockResolvedValue({ count: 1 });
    mocks.txMaterialUpdateMany.mockResolvedValue({ count: 1 });
    mocks.txInventoryUpdate.mockResolvedValue({
      materialId: 'mat-1',
      quantity: 15,
    });
    mocks.txJobUsageFindFirst.mockResolvedValue(null);
    mocks.txJobUsageCreate.mockResolvedValue({
      id: 'usage-2',
      cost: new Prisma.Decimal('5'),
    });
    mocks.txJobUsageAggregate.mockResolvedValue({
      _sum: { cost: new Prisma.Decimal('15') },
    });
    mocks.txProductionJobUpdate.mockResolvedValue({ id: 'job-1', actualCost: new Prisma.Decimal('15') });

    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    const response = await POST(makeRequest({ materialId: 'mat-1', width_mm: 100, quantity: 1, unit: 'unit' }), { params: Promise.resolve({ jobId: 'job-1' }) } as any);
    const json = await response.json();

    expect(json.ok).toBe(true);
    expect(mocks.txProductionJobUpdate.mock.calls[0][0].data.actualCost.toString()).toBe('15');
  });

  it('does not change stock, usage records, or actualCost when stock is insufficient', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 'job-1' }])
        .mockResolvedValueOnce([{ id: 'mat-1', stock: 1, unit: 'unit' }])
        .mockResolvedValueOnce([]),
      productionJob: {
        findUnique: mocks.txProductionJobFindUnique,
        update: mocks.txProductionJobUpdate,
      },
      material: {
        findUnique: mocks.txMaterialFindUnique,
        updateMany: mocks.txMaterialUpdateMany,
      },
      format: { findUnique: mocks.txFormatFindUnique },
      inventoryItem: {
        upsert: mocks.txInventoryUpsert,
        updateMany: mocks.txInventoryUpdateMany,
        update: mocks.txInventoryUpdate,
      },
      jobMaterialUsage: {
        create: mocks.txJobUsageCreate,
        aggregate: mocks.txJobUsageAggregate,
        findFirst: mocks.txJobUsageFindFirst,
      },
    } as any;

    mocks.txProductionJobFindUnique.mockResolvedValue({ id: 'job-1' });
    mocks.txMaterialFindUnique.mockResolvedValue({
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
    });
    mocks.txInventoryUpsert.mockResolvedValue({
      materialId: 'mat-1',
      quantity: 1,
      costPerUnit: new Prisma.Decimal('5'),
    });
    mocks.txInventoryUpdateMany.mockResolvedValue({ count: 0 });
    mocks.txMaterialUpdateMany.mockResolvedValue({ count: 0 });
    mocks.txJobUsageFindFirst.mockResolvedValue(null);

    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    const response = await POST(makeRequest({ materialId: 'mat-1', width_mm: 100, quantity: 2, unit: 'unit' }), { params: Promise.resolve({ jobId: 'job-1' }) } as any);
    const json = await response.json();

    expect(response.status).toBe(409);
    expect(json).toEqual({
      ok: false,
      errors: [{ field: 'inventory', message: 'Insufficient stock' }],
    });
    expect(mocks.txJobUsageCreate).not.toHaveBeenCalled();
    expect(mocks.txInventoryUpdate).not.toHaveBeenCalled();
    expect(mocks.txProductionJobUpdate).not.toHaveBeenCalled();
  });

  it('blocks duplicate material consumption for the same job', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 'job-1' }])
        .mockResolvedValueOnce([{ id: 'mat-1', stock: 10, unit: 'unit' }])
        .mockResolvedValueOnce([]),
      productionJob: {
        findUnique: mocks.txProductionJobFindUnique,
        update: mocks.txProductionJobUpdate,
      },
      material: { findUnique: mocks.txMaterialFindUnique, updateMany: mocks.txMaterialUpdateMany },
      format: { findUnique: mocks.txFormatFindUnique },
      inventoryItem: {
        upsert: mocks.txInventoryUpsert,
        updateMany: mocks.txInventoryUpdateMany,
        update: mocks.txInventoryUpdate,
      },
      jobMaterialUsage: {
        create: mocks.txJobUsageCreate,
        aggregate: mocks.txJobUsageAggregate,
        findFirst: mocks.txJobUsageFindFirst,
      },
    } as any;

    mocks.txProductionJobFindUnique.mockResolvedValue({ id: 'job-1' });
    mocks.txMaterialFindUnique.mockResolvedValue({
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
      stock: 10,
    });
    mocks.txInventoryUpsert.mockResolvedValue({ materialId: 'mat-1', quantity: 10, costPerUnit: new Prisma.Decimal('5') });
    mocks.txInventoryUpdateMany.mockResolvedValue({ count: 1 });
    mocks.txMaterialUpdateMany.mockResolvedValue({ count: 1 });
    mocks.txJobUsageFindFirst.mockResolvedValue({ id: 'existing-usage' });

    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    const response = await POST(makeRequest({ materialId: 'mat-1', width_mm: 100, quantity: 2, unit: 'unit' }), { params: Promise.resolve({ jobId: 'job-1' }) } as any);
    const json = await response.json();

    expect(response.status).toBe(409);
    expect(json).toEqual({
      ok: false,
      errors: [{ field: 'material', message: 'Material already consumed for this job' }],
    });
    expect(mocks.txJobUsageCreate).not.toHaveBeenCalled();
  });

  it('returns 409 when a concurrent duplicate insert hits the unique job/material constraint', async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: 'job-1' }])
        .mockResolvedValueOnce([{ id: 'mat-1', stock: 10, unit: 'unit' }])
        .mockResolvedValueOnce([]),
      productionJob: {
        findUnique: mocks.txProductionJobFindUnique,
        update: mocks.txProductionJobUpdate,
      },
      material: {
        findUnique: mocks.txMaterialFindUnique,
        updateMany: mocks.txMaterialUpdateMany,
      },
      format: { findUnique: mocks.txFormatFindUnique },
      inventoryItem: {
        upsert: mocks.txInventoryUpsert,
        updateMany: mocks.txInventoryUpdateMany,
        update: mocks.txInventoryUpdate,
      },
      jobMaterialUsage: {
        create: mocks.txJobUsageCreate,
        aggregate: mocks.txJobUsageAggregate,
        findFirst: mocks.txJobUsageFindFirst,
      },
    } as any;

    mocks.txProductionJobFindUnique.mockResolvedValue({ id: 'job-1' });
    mocks.txMaterialFindUnique.mockResolvedValue({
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
      stock: 10,
    });
    mocks.txInventoryUpsert.mockResolvedValue({ materialId: 'mat-1', quantity: 10, costPerUnit: new Prisma.Decimal('5') });
    mocks.txInventoryUpdateMany.mockResolvedValue({ count: 1 });
    mocks.txMaterialUpdateMany.mockResolvedValue({ count: 1 });
    mocks.txJobUsageFindFirst.mockResolvedValue(null);
    mocks.txJobUsageCreate.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: 'test',
      meta: { target: ['jobId', 'materialId'] },
    }));

    vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) => cb(tx));

    const response = await POST(makeRequest({ materialId: 'mat-1', width_mm: 100, quantity: 2, unit: 'unit' }), { params: Promise.resolve({ jobId: 'job-1' }) } as any);
    const json = await response.json();

    expect(response.status).toBe(409);
    expect(json).toEqual({
      ok: false,
      errors: [{ field: 'material', message: 'Material already consumed for this job' }],
    });
  });
});
