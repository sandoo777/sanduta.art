import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  purchaseOrderFindUnique: vi.fn(),
  purchaseOrderUpdate: vi.fn(),
  purchaseOrderEventCreate: vi.fn(),
  inventoryUpsert: vi.fn(),
  stockMovementUpdateMany: vi.fn(),
  transaction: vi.fn(),
  createStockMovementRecord: vi.fn(),
}));

vi.mock('@/lib/auth-helpers', () => ({
  requireRole: mocks.requireRole.mockResolvedValue({
    user: { id: 'user-1', role: 'ADMIN', email: 'admin@test.local' },
    error: null,
  }),
}));

vi.mock('@/lib/stock-movements', () => ({
  createStockMovementRecord: mocks.createStockMovementRecord.mockResolvedValue({ id: 'movement-1' }),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    $transaction: mocks.transaction,
    purchaseOrder: {
      findUnique: mocks.purchaseOrderFindUnique,
      update: mocks.purchaseOrderUpdate,
    },
    purchaseOrderEvent: {
      create: mocks.purchaseOrderEventCreate,
    },
    inventoryItem: {
      upsert: mocks.inventoryUpsert,
    },
  },
}));

import { POST } from '@/app/api/purchase-orders/[id]/receive/route';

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

describe('purchase order receiving OpenAPI contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.purchaseOrderFindUnique.mockResolvedValue({
      id: 'po-1',
      status: 'SENT',
      lines: [],
    });
    mocks.inventoryUpsert.mockResolvedValue({ id: 'inv-1', materialId: 'mat-1', quantity: 10 });
    mocks.purchaseOrderUpdate.mockResolvedValue({ id: 'po-1', status: 'RECEIVED' });
    mocks.purchaseOrderEventCreate.mockResolvedValue({ id: 'event-1' });
    mocks.transaction.mockImplementation(async (callback: (tx: Record<string, unknown>) => Promise<unknown>) => {
      const tx = {
        inventoryItem: {
          upsert: mocks.inventoryUpsert,
        },
        stockMovement: {
          updateMany: mocks.stockMovementUpdateMany,
        },
      };
      return callback(tx as Record<string, unknown>);
    });
    mocks.stockMovementUpdateMany.mockResolvedValue({ count: 1 });
  });

  it('documents the live purchase receiving route and keeps runtime behavior aligned with the canonical contract', async () => {
    const raw = readFileSync(openApiPath, 'utf8');
    const doc = JSON.parse(raw) as Record<string, unknown>;

    expect(doc.openapi).toMatch(/^3\./);
    const route = (doc.paths as Record<string, unknown>)['/api/purchase-orders/{id}/receive'] as Record<string, unknown>;
    expect(route).toBeDefined();
    expect((route.post as Record<string, unknown>).operationId).toBe('receivePurchaseOrder');
    expect((route.post as Record<string, unknown>).tags).toEqual(['Purchasing']);

    const parameters = (route.post as Record<string, unknown>).parameters as Array<Record<string, unknown>>;
    expect(parameters[0].name).toBe('id');
    expect(parameters[0].required).toBe(true);

    const requestBody = (route.post as Record<string, unknown>).requestBody as Record<string, unknown>;
    const requestSchemaRef = (requestBody.content as Record<string, unknown>)['application/json'].schema as Record<string, unknown>;
    const requestSchema = resolveRef<Record<string, unknown>>(doc, requestSchemaRef.$ref as string);
    expect((requestSchema.properties as Record<string, unknown>).receivedQuantities).toBeDefined();

    const successResponse = ((route.post as Record<string, unknown>).responses as Record<string, unknown>)['200'] as Record<string, unknown>;
    const successSchemaRef = ((successResponse.content as Record<string, unknown>)['application/json'].schema as Record<string, unknown>).$ref as string;
    const successSchema = resolveRef<Record<string, unknown>>(doc, successSchemaRef);
    expect((successSchema.properties as Record<string, unknown>).ok).toBeDefined();
    expect((successSchema.properties as Record<string, unknown>).item).toBeDefined();

    const response = await POST(
      new NextRequest('http://localhost/api/purchase-orders/po-1/receive', {
        method: 'POST',
        body: JSON.stringify({
          receivedQuantities: [{ materialId: 'mat-1', quantity: 5, unit: 'pcs' }],
        }),
        headers: { 'Content-Type': 'application/json' },
      }),
      { params: Promise.resolve({ id: 'po-1' }) } as unknown as { params: Promise<{ id: string }> }
    );

    expect(response.status).toBe(200);
    const body = await response.json() as { ok?: boolean; item?: { status?: string } };
    expect(body.ok).toBe(true);
    expect(body.item?.status).toBe('RECEIVED');
    expect(mocks.createStockMovementRecord).toHaveBeenCalled();
    expect(mocks.inventoryUpsert).toHaveBeenCalled();
  });
});
