import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const prismaMock = vi.hoisted(() => ({
  productionJob: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  user: {
    findUnique: vi.fn(),
  },
  machine: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  printMethod: {
    findUnique: vi.fn(),
  },
  material: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    updateMany: vi.fn(),
  },
  materialUsage: {
    findFirst: vi.fn(),
    create: vi.fn(),
  },
  order: {
    findUnique: vi.fn(),
  },
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
  printMethodConsumable: {
    findMany: vi.fn(),
  },
}));

vi.mock('@/lib/prisma', () => ({
  prisma: prismaMock,
}));

vi.mock('@/lib/auth-middleware', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth-middleware')>('@/lib/auth-middleware');

  return {
    ...actual,
    withRole: (_roles: unknown, handler: unknown) => handler as typeof actual.withRole,
    resolveRouteParamValue: async (_params: unknown, key: string) => (key === 'id' ? 'job-1' : ''),
  };
});

vi.mock('@/lib/rate-limit', () => ({
  rateLimit: vi.fn().mockResolvedValue({ allowed: true }),
  RATE_LIMITS: {
    API_GENERAL: 'API_GENERAL',
    API_STRICT: 'API_STRICT',
  },
}));

vi.mock('@/lib/audit-log', () => ({
  logAuditAction: vi.fn().mockResolvedValue(undefined),
  AUDIT_ACTIONS: {
    PRODUCTION_STATUS_CHANGE: 'PRODUCTION_STATUS_CHANGE',
    PRODUCTION_DELETE: 'PRODUCTION_DELETE',
  },
}));

vi.mock('@/modules/materials/server', () => ({
  getCompatibleMaterials: vi.fn().mockResolvedValue([{ id: 'mat-1' }]),
}));

import { PATCH } from '@/app/api/admin/production/[id]/route';
import { prisma } from '@/lib/prisma';

const openApiPath = path.join(process.cwd(), 'sanduta_art_architecture_rules', 'contracts', 'openapi.json');

function resolveRef<T>(doc: Record<string, unknown>, ref: string): T {
  const key = ref
    .replace('#/', '')
    .split('/')
    .reduce<Record<string, unknown> | undefined>((acc, part) => {
      if (!acc || typeof acc !== 'object') {
        return undefined;
      }
      return acc[part] as Record<string, unknown> | undefined;
    }, doc as Record<string, unknown>);

  if (!key) {
    throw new Error(`Unable to resolve ref: ${ref}`);
  }

  return key as T;
}

describe('production lifecycle OpenAPI contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    const baseJob = {
      id: 'job-1',
      orderId: 'order-1',
      name: 'Production Job',
      status: 'PENDING',
      priority: 'NORMAL',
      assignedToId: null,
      machineId: 'machine-1',
      printMethodId: 'pm-1',
      materialId: 'mat-1',
      startedAt: null,
      completedAt: null,
      dueDate: null,
      notes: null,
      quantity: 5,
      productId: null,
      estimatedCost: null,
      estimatedMinutes: null,
    };

    vi.mocked(prisma.productionJob.findUnique).mockResolvedValue(baseJob as never);
    vi.mocked(prisma.productionJob.update).mockResolvedValue({
      ...baseJob,
      status: 'IN_PROGRESS',
      startedAt: new Date('2026-11-09T10:00:00.000Z'),
    } as never);
    vi.mocked(prisma.order.findUnique).mockResolvedValue({
      id: 'order-1',
      customerName: 'Jane Doe',
      totalPrice: 456.78,
      status: 'PENDING',
    } as never);
    vi.mocked(prisma.machine.findUnique).mockResolvedValue({
      id: 'machine-1',
      name: 'Machine 1',
      active: true,
      status: 'AVAILABLE',
      compatiblePrintMethodIds: ['pm-1'],
    } as never);
    vi.mocked(prisma.printMethod.findUnique).mockResolvedValue({
      id: 'pm-1',
      name: 'PM 1',
      active: true,
      isOutsourced: false,
      costFurnizorPerM2: null,
      costFurnizorPerUnit: null,
      markup: null,
    } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'user-1',
      role: 'OPERATOR',
    } as never);
    vi.mocked(prisma.material.findUnique).mockResolvedValue({
      id: 'mat-1',
      name: 'Material 1',
      active: true,
      consumptionType: 'AREA_BASED',
      unit: 'm2',
      wastePercent: 0,
      stock: 100,
    } as never);
    vi.mocked(prisma.material.findMany).mockResolvedValue([{ id: 'mat-1' }] as never);
    vi.mocked(prisma.materialUsage.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.$transaction).mockImplementation(async (callback) => {
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([{ id: 'job-1', status: 'PENDING', completedAt: null }]),
        machine: {
          update: vi.fn().mockResolvedValue({ id: 'machine-1' }),
          findUnique: vi.fn().mockResolvedValue(null),
        },
        productionJob: {
          update: vi.fn().mockResolvedValue({
            ...baseJob,
            status: 'IN_PROGRESS',
            startedAt: new Date('2026-11-09T10:00:00.000Z'),
            order: {
              id: 'order-1',
              customerName: 'Jane Doe',
              totalPrice: '456.78',
              status: 'PENDING',
            },
          }),
        },
        materialUsage: {
          create: vi.fn().mockResolvedValue({ id: 'usage-1' }),
          findFirst: vi.fn().mockResolvedValue(null),
        },
        material: {
          findMany: vi.fn().mockResolvedValue([{ id: 'mat-1' }]),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        printMethodConsumable: {
          findMany: vi.fn().mockResolvedValue([]),
        },
      };

      return callback(tx);
    });
  });

  it('defines the canonical OpenAPI 3 contract for the Production lifecycle PATCH operation', () => {
    const raw = readFileSync(openApiPath, 'utf8');
    const doc = JSON.parse(raw) as Record<string, unknown>;

    expect(doc.openapi).toMatch(/^3\./);
    const route = (doc.paths as Record<string, unknown>)['/api/admin/production/{id}'] as Record<string, unknown>;
    expect(route).toBeDefined();

    const patch = route.patch as Record<string, unknown>;
    expect(patch.operationId).toBe('updateProductionJobStatus');
    expect(patch.security).toEqual([{ sessionAuth: [] }]);
    expect((patch.parameters as Array<Record<string, unknown>>)[0].name).toBe('id');
    expect((patch.requestBody as Record<string, unknown>).required).toBe(true);

    const requestBody = patch.requestBody as Record<string, unknown>;
    const requestContent = requestBody.content as Record<string, unknown>;
    const requestMediaType = requestContent['application/json'] as Record<string, unknown>;
    const requestSchemaRef = requestMediaType.schema as Record<string, unknown>;
    const requestSchema = resolveRef<Record<string, unknown>>(doc, requestSchemaRef.$ref as string);
    expect(requestSchema.properties).toBeDefined();
    expect((requestSchema.properties as Record<string, unknown>).status).toBeDefined();
    expect((requestSchema.properties as Record<string, unknown>).priority).toBeDefined();

    const response200 = (patch.responses as Record<string, unknown>)['200'] as Record<string, unknown>;
    const response200Content = response200.content as Record<string, unknown>;
    const response200Media = response200Content['application/json'] as Record<string, unknown>;
    const response200Schema = response200Media.schema as Record<string, unknown>;
    const successSchema = resolveRef<Record<string, unknown>>(doc, response200Schema.$ref as string);
    expect((successSchema.properties as Record<string, unknown>).status).toBeDefined();
    expect((successSchema.properties as Record<string, unknown>).order).toBeDefined();

    const response400 = (patch.responses as Record<string, unknown>)['400'] as Record<string, unknown>;
    const response400Content = response400.content as Record<string, unknown>;
    const response400Media = response400Content['application/json'] as Record<string, unknown>;
    const response400Schema = response400Media.schema as Record<string, unknown>;
    const validationErrorRef = (response400Schema.oneOf as Array<Record<string, unknown>>)[0].$ref as string;
    const validationError = resolveRef<Record<string, unknown>>(doc, validationErrorRef);
    expect((validationError.properties as Record<string, unknown>).errors).toBeDefined();
  });

  it('keeps the runtime PATCH route aligned with the documented lifecycle contract', async () => {
    const response = await PATCH(
      new NextRequest('http://localhost:3000/api/admin/production/job-1', {
        method: 'PATCH',
        body: JSON.stringify({ status: 'IN_PROGRESS' }),
        headers: { 'Content-Type': 'application/json' },
      }),
      {
        params: Promise.resolve({ id: 'job-1' }),
        user: { id: 'admin-1', role: 'ADMIN', email: 'admin@test.local' },
      } as never
    );

    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.status).toBe('IN_PROGRESS');
    expect(body.id).toBe('job-1');
    expect(body.order).toMatchObject({ id: 'order-1' });
  });

  it('rejects invalid lifecycle transitions with the documented business error', async () => {
    const response = await PATCH(
      new NextRequest('http://localhost:3000/api/admin/production/job-1', {
        method: 'PATCH',
        body: JSON.stringify({ status: 'COMPLETED' }),
        headers: { 'Content-Type': 'application/json' },
      }),
      {
        params: Promise.resolve({ id: 'job-1' }),
        user: { id: 'admin-1', role: 'ADMIN', email: 'admin@test.local' },
      } as never
    );

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toContain('Invalid status transition');
  });

  it('defines the canonical OpenAPI 3 contract for the Purchase Order receive endpoint', () => {
    const raw = readFileSync(openApiPath, 'utf8');
    const doc = JSON.parse(raw) as Record<string, unknown>;
    const route = (doc.paths as Record<string, unknown>)['/api/purchase-orders/{id}/receive'] as Record<string, unknown>;

    expect(route).toBeDefined();

    const post = route.post as Record<string, unknown>;
    expect(post.operationId).toBe('receivePurchaseOrder');
    expect(post.security).toEqual([{ sessionAuth: [] }]);

    const params = post.parameters as Array<Record<string, unknown>>;
    expect(params.some((param) => param.name === 'id' && param.in === 'path' && param.required === true)).toBe(true);

    const requestBody = post.requestBody as Record<string, unknown>;
    const requestContent = requestBody.content as Record<string, unknown>;
    const requestSchemaRef = ((requestContent['application/json'] as Record<string, unknown>).schema as Record<string, unknown>);
    const requestSchema = resolveRef<Record<string, unknown>>(doc, requestSchemaRef.$ref as string);

    expect((requestSchema.properties as Record<string, unknown>).receivedQuantities).toBeDefined();
    expect((requestSchema.properties as Record<string, unknown>).receivedQuantities.type).toBe('array');

    const response200 = (post.responses as Record<string, unknown>)['200'] as Record<string, unknown>;
    const response200Content = response200.content as Record<string, unknown>;
    const response200Schema = ((response200Content['application/json'] as Record<string, unknown>).schema as Record<string, unknown>);
    const response200Model = resolveRef<Record<string, unknown>>(doc, response200Schema.$ref as string);

    expect((response200Model.properties as Record<string, unknown>).ok).toBeDefined();
    expect((response200Model.properties as Record<string, unknown>).item).toBeDefined();

    const itemSchema = resolveRef<Record<string, unknown>>(doc, ((response200Model.properties as Record<string, unknown>).item as Record<string, unknown>).$ref as string);
    expect((itemSchema.properties as Record<string, unknown>).id).toBeDefined();
    expect((itemSchema.properties as Record<string, unknown>).status).toBeDefined();

    const response400 = (post.responses as Record<string, unknown>)['400'] as Record<string, unknown>;
    const response400Content = response400.content as Record<string, unknown>;
    const schema = ((response400Content['application/json'] as Record<string, unknown>).schema as Record<string, unknown>);
    expect(schema.$ref || schema.oneOf).toBeDefined();
  });
});
