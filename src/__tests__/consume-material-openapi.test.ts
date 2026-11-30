import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  prismaTransaction: vi.fn(),
  txProductionJobFindUnique: vi.fn(),
  txMaterialFindUnique: vi.fn(),
  txFormatFindUnique: vi.fn(),
  txInventoryUpsert: vi.fn(),
  txInventoryUpdateMany: vi.fn(),
  txMaterialUpdateMany: vi.fn(),
  txInventoryUpdate: vi.fn(),
  txJobUsageCreate: vi.fn(),
  txJobUsageAggregate: vi.fn(),
  txJobUsageFindFirst: vi.fn(),
  txProductionJobUpdate: vi.fn(),
}));

vi.mock('@/lib/auth-helpers', () => ({
  requireRole: mocks.requireRole.mockResolvedValue({
    user: { id: 'user-1', role: 'ADMIN', email: 'admin@test.local' },
    error: null,
  }),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    $transaction: mocks.prismaTransaction,
    productionJob: { findUnique: mocks.txProductionJobFindUnique, update: mocks.txProductionJobUpdate },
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
  },
}));

vi.mock('@/modules/materials/inventory', () => ({
  calculateMaterialConsumption: vi.fn((input: Record<string, unknown>) => ({
    consumed: Number(input.quantity ?? 2),
    unit: 'unit',
    area_m2: null,
    length_m: null,
  })),
  normalizeMaterialUnit: vi.fn((value?: string | null) => value ?? 'unit'),
  toAreaM2: vi.fn(),
}));

import { POST } from '@/app/api/jobs/[jobId]/consume-material/route';
import { prisma } from '@/lib/prisma';

const openApiPath = path.join(process.cwd(), 'sanduta_art_architecture_rules', 'contracts', 'openapi.json');

function resolveRef<T>(doc: Record<string, unknown>, ref: string): T {
  const key = ref.replace('#/', '').split('/').reduce<Record<string, unknown> | undefined>((acc, part) => {
    if (!acc || typeof acc !== 'object') return undefined;
    return acc[part] as Record<string, unknown> | undefined;
  }, doc as Record<string, unknown>);

  if (!key) {
    throw new Error(`Unable to resolve ref: ${ref}`);
  }

  return key as T;
}

describe('material consumption OpenAPI contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('defines the canonical OpenAPI 3 contract for the job material consumption endpoint', () => {
    const raw = readFileSync(openApiPath, 'utf8');
    const doc = JSON.parse(raw);

    expect(doc.openapi).toMatch(/^3\./);
    const route = doc.paths['/api/jobs/{jobId}/consume-material'];
    expect(route).toBeDefined();
    expect(route.post.operationId).toBe('consumeMaterialForProductionJob');
    expect(route.post.parameters).toHaveLength(1);
    expect(route.post.parameters[0].name).toBe('jobId');
    expect(route.post.parameters[0].required).toBe(true);
    expect(route.post.requestBody.required).toBe(true);

    const requestSchema = resolveRef<Record<string, unknown>>(doc, route.post.requestBody.content['application/json'].schema.$ref);
    const requiredFields = requestSchema.required as string[];
    expect(requiredFields).toEqual(expect.arrayContaining(['materialId']));

    const successSchema = resolveRef<Record<string, unknown>>(doc, route.post.responses['201'].content['application/json'].schema.$ref);
    expect(successSchema.properties).toBeDefined();
    expect((successSchema.properties as Record<string, unknown>).ok).toMatchObject({ const: true });
    expect((successSchema.properties as Record<string, unknown>).usage).toBeDefined();

    const validationError = resolveRef<Record<string, unknown>>(doc, route.post.responses['400'].content['application/json'].schema.$ref);
    expect((validationError.properties as Record<string, unknown>).error).toBeDefined();
    expect((validationError.properties as Record<string, unknown>).timestamp).toBeDefined();

    const duplicateError = resolveRef<Record<string, unknown>>(doc, route.post.responses['409'].content['application/json'].schema.$ref);
    expect((duplicateError.properties as Record<string, unknown>).ok).toMatchObject({ const: false });
    expect((duplicateError.properties as Record<string, unknown>).errors).toBeDefined();
  });

  it('keeps runtime validation aligned with the documented request schema', async () => {
    const response = await POST(
      new NextRequest('http://localhost/api/jobs/job-1/consume-material', {
        method: 'POST',
        body: JSON.stringify({ width_mm: 100, quantity: 2 }),
        headers: { 'Content-Type': 'application/json' },
      }),
      { params: Promise.resolve({ jobId: 'job-1' }) } as unknown as { params: Promise<{ jobId: string }> }
    );

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe('Material ID este obligatoriu');
    expect(body.timestamp).toEqual(expect.any(String));
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
