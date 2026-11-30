import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  createErrorResponse: vi.fn((message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  ),
  logApiError: vi.fn(),
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
  purchaseOrderFindUnique: vi.fn(),
  purchaseOrderUpdate: vi.fn(),
  purchaseOrderEventCreate: vi.fn(),
  inventoryUpsert: vi.fn(),
  inventoryUpdate: vi.fn(),
  stockMovementCreate: vi.fn(),
  stockMovementFindFirst: vi.fn(),
  prismaTransaction: vi.fn(),
}));

vi.mock('@/lib/auth-helpers', () => ({
  requireRole: mocks.requireRole.mockResolvedValue({
    user: { id: 'user-1', role: 'ADMIN', email: 'admin@test.local' },
    error: null,
  }),
}));

vi.mock('@/lib/logger', () => ({
  createErrorResponse: mocks.createErrorResponse,
  logApiError: mocks.logApiError,
  logger: mocks.logger,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    $transaction: mocks.prismaTransaction,
    purchaseOrder: {
      findUnique: mocks.purchaseOrderFindUnique,
      update: mocks.purchaseOrderUpdate,
    },
    purchaseOrderEvent: {
      create: mocks.purchaseOrderEventCreate,
    },
    inventoryItem: {
      upsert: mocks.inventoryUpsert,
      update: mocks.inventoryUpdate,
    },
    stockMovement: {
      findFirst: mocks.stockMovementFindFirst,
      create: mocks.stockMovementCreate,
    },
  },
}));

import { POST } from '@/app/api/purchase-orders/[id]/receive/route';
import { prisma } from '@/lib/prisma';

describe('POST /api/purchase-orders/[id]/receive', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.purchaseOrderFindUnique.mockReset();
    mocks.purchaseOrderUpdate.mockReset();
    mocks.purchaseOrderEventCreate.mockReset();
    mocks.inventoryUpsert.mockReset();
    mocks.inventoryUpdate.mockReset();
    mocks.stockMovementCreate.mockReset();
    mocks.stockMovementFindFirst.mockReset();
    mocks.prismaTransaction.mockReset();
  });

  it('increments inventory exactly once for each received quantity and records a stock movement', async () => {
    mocks.purchaseOrderFindUnique.mockResolvedValue({
      id: 'po-1',
      status: 'SENT',
      lines: [],
    });
    mocks.purchaseOrderUpdate.mockResolvedValue({ id: 'po-1', status: 'RECEIVED' });
    mocks.inventoryUpsert.mockResolvedValue({
      id: 'inv-1',
      materialId: 'mat-1',
      quantity: 10,
    });
    mocks.stockMovementFindFirst.mockResolvedValue(null);
    mocks.stockMovementCreate.mockResolvedValue({ id: 'mov-1' });
    mocks.prismaTransaction.mockImplementation(async (cb: any) => cb({
      inventoryItem: {
        upsert: mocks.inventoryUpsert,
      },
      stockMovement: {
        findFirst: mocks.stockMovementFindFirst,
        create: mocks.stockMovementCreate,
      },
    }));

    const response = await POST(
      new NextRequest('http://localhost/api/purchase-orders/po-1/receive', {
        method: 'POST',
        body: JSON.stringify({
          receivedQuantities: [{ materialId: 'mat-1', quantity: 5 }],
        }),
        headers: { 'Content-Type': 'application/json' },
      }),
      { params: Promise.resolve({ id: 'po-1' }) } as any
    );

    const json = await response.json();

    expect(json.ok).toBe(true);
    expect(mocks.inventoryUpsert).toHaveBeenCalledTimes(1);
    expect(mocks.inventoryUpsert.mock.calls[0][0].update.quantity).toEqual({ increment: 5 });
    expect(mocks.stockMovementCreate).toHaveBeenCalledTimes(1);
    expect(mocks.stockMovementCreate.mock.calls[0][0].data.direction).toBe('IN');
    expect(mocks.stockMovementCreate.mock.calls[0][0].data.type).toBe('PURCHASE_RECEIPT');
    expect(mocks.inventoryUpdate).not.toHaveBeenCalled();
    expect((prisma.inventoryItem as any).update).not.toHaveBeenCalled();
  });

  it('skips duplicate stock movements when the idempotency key already exists', async () => {
    mocks.purchaseOrderFindUnique.mockResolvedValue({
      id: 'po-1',
      status: 'SENT',
      lines: [],
    });
    mocks.purchaseOrderUpdate.mockResolvedValue({ id: 'po-1', status: 'RECEIVED' });
    mocks.inventoryUpsert.mockResolvedValue({
      id: 'inv-1',
      materialId: 'mat-1',
      quantity: 10,
    });
    mocks.stockMovementFindFirst.mockResolvedValue({
      id: 'existing-movement',
      materialId: 'mat-1',
      inventoryItemId: null,
      direction: 'IN',
      type: 'PURCHASE_RECEIPT',
      quantity: 5,
      unit: 'unit',
      referenceType: 'purchase_order',
      referenceId: 'po-1',
      idempotencyKey: 'po-receipt:po-1:mat-1:5',
    });
    mocks.prismaTransaction.mockImplementation(async (cb: any) => cb({
      inventoryItem: {
        upsert: mocks.inventoryUpsert,
      },
      stockMovement: {
        findFirst: mocks.stockMovementFindFirst,
        create: mocks.stockMovementCreate,
        updateMany: vi.fn(),
      },
    }));

    const response = await POST(
      new NextRequest('http://localhost/api/purchase-orders/po-1/receive', {
        method: 'POST',
        body: JSON.stringify({
          receivedQuantities: [{ materialId: 'mat-1', quantity: 5 }],
        }),
        headers: { 'Content-Type': 'application/json' },
      }),
      { params: Promise.resolve({ id: 'po-1' }) } as any
    );

    expect(response.status).toBe(200);
    expect(mocks.stockMovementCreate).not.toHaveBeenCalled();
  });

  it('aborts the inventory update when the stock movement write fails', async () => {
    mocks.purchaseOrderFindUnique.mockResolvedValue({
      id: 'po-1',
      status: 'SENT',
      lines: [],
    });
    mocks.stockMovementFindFirst.mockResolvedValue(null);
    mocks.stockMovementCreate.mockRejectedValueOnce(new Error('movement write failed'));
    mocks.prismaTransaction.mockImplementation(async (cb: any) => cb({
      inventoryItem: {
        upsert: mocks.inventoryUpsert,
      },
      stockMovement: {
        findFirst: mocks.stockMovementFindFirst,
        create: mocks.stockMovementCreate,
        updateMany: vi.fn(),
      },
    }));

    const response = await POST(
      new NextRequest('http://localhost/api/purchase-orders/po-1/receive', {
        method: 'POST',
        body: JSON.stringify({
          receivedQuantities: [{ materialId: 'mat-1', quantity: 5 }],
        }),
        headers: { 'Content-Type': 'application/json' },
      }),
      { params: Promise.resolve({ id: 'po-1' }) } as any
    );

    expect(response.status).toBe(500);
    expect(mocks.inventoryUpsert).not.toHaveBeenCalled();
  });
});
