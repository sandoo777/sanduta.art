import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { createStockMovementRecord, getStockMovementAudit } from '@/lib/stock-movements';

describe('stock movement ledger', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('marks the audit as history incomplete when no opening stock is known', async () => {
    const client = {
      material: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'mat-1', name: 'Paper', stock: 18 },
        ]),
      },
      stockMovement: {
        groupBy: vi.fn().mockResolvedValue([
          { materialId: 'mat-1', direction: 'IN', _sum: { quantity: 25 } },
          { materialId: 'mat-1', direction: 'OUT', _sum: { quantity: 7 } },
        ]),
      },
    } as any;

    const audit = await getStockMovementAudit(client);

    expect(audit).toHaveLength(1);
    expect(audit[0].ledgerIn).toBe(25);
    expect(audit[0].ledgerOut).toBe(7);
    expect(audit[0].ledgerDelta).toBe(18);
    expect(audit[0].historyStatus).toBe('history incomplete');
    expect(audit[0].isDiscrepancy).toBe(false);
  });

  it('skips duplicate stock movements when the idempotency key already exists', async () => {
    const existing = {
      id: 'mov-existing',
      materialId: 'mat-1',
      direction: 'IN',
      type: 'PURCHASE_RECEIPT',
      quantity: 5,
      unit: 'unit',
      referenceType: 'purchase_order',
      referenceId: 'po-1',
      idempotencyKey: 'stock:mat-1:IN:PURCHASE_RECEIPT:purchase_order:po-1:5:unit',
    };
    const client = {
      stockMovement: {
        findUnique: vi.fn().mockResolvedValue(existing),
        create: vi.fn(),
      },
    } as any;

    const result = await createStockMovementRecord({
      materialId: 'mat-1',
      direction: 'IN',
      type: 'PURCHASE_RECEIPT',
      quantity: 5,
      unit: 'unit',
      referenceType: 'purchase_order',
      referenceId: 'po-1',
      actorId: 'user-1',
    }, client);

    expect(client.stockMovement.findUnique).toHaveBeenCalledWith({
      where: { idempotencyKey: expect.stringContaining('stock:mat-1:IN:PURCHASE_RECEIPT:purchase_order:po-1:5:unit') },
      select: expect.any(Object),
    });
    expect(client.stockMovement.create).not.toHaveBeenCalled();
    expect(result).toEqual(existing);
  });

  it('keeps material and inventory reconciliation separate', async () => {
    const client = {
      material: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'mat-1', name: 'Paper', stock: 12 },
        ]),
      },
      inventoryItem: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'inv-1', materialId: 'mat-1', quantity: 8, material: { name: 'Paper' } },
        ]),
      },
      stockMovement: {
        groupBy: vi.fn().mockResolvedValue([
          { materialId: 'mat-1', inventoryItemId: 'inv-1', direction: 'IN', _sum: { quantity: 10 } },
          { materialId: 'mat-1', inventoryItemId: 'inv-1', direction: 'OUT', _sum: { quantity: 2 } },
        ]),
      },
    } as any;

    const audit = await getStockMovementAudit(client);

    expect(audit.some((row) => row.entityType === 'material')).toBe(true);
    expect(audit.some((row) => row.entityType === 'inventoryItem')).toBe(true);
    expect(audit.find((row) => row.entityType === 'material')?.historyStatus).toBe('history incomplete');
    expect(audit.find((row) => row.entityType === 'inventoryItem')?.historyStatus).toBe('history incomplete');
  });

  it('detects a real discrepancy when opening balance and complete history are known', async () => {
    const client = {
      material: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'mat-1', name: 'Paper', stock: 40 },
        ]),
      },
      inventoryItem: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      stockMovement: {
        groupBy: vi.fn().mockResolvedValue([
          { materialId: 'mat-1', direction: 'IN', _sum: { quantity: 20 } },
          { materialId: 'mat-1', direction: 'OUT', _sum: { quantity: 5 } },
        ]),
      },
    } as any;

    const audit = await getStockMovementAudit(client, {
      openingMaterialStockById: { 'mat-1': 20 },
    });

    expect(audit[0].historyStatus).toBe('history complete');
    expect(audit[0].isDiscrepancy).toBe(true);
    expect(audit[0].difference).toBe(40 - 15);
  });

  it('rejects the same idempotency key when the payload changes', async () => {
    const client = {
      stockMovement: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'mov-existing',
          materialId: 'mat-1',
          direction: 'IN',
          type: 'PURCHASE_RECEIPT',
          quantity: 5,
          unit: 'unit',
          referenceType: 'purchase_order',
          referenceId: 'po-1',
          idempotencyKey: 'stock:mat-1:IN:PURCHASE_RECEIPT:purchase_order:po-1:5:unit',
        }),
        create: vi.fn(),
      },
    } as any;

    await expect(createStockMovementRecord({
      materialId: 'mat-1',
      direction: 'IN',
      type: 'PURCHASE_RECEIPT',
      quantity: 6,
      unit: 'unit',
      referenceType: 'purchase_order',
      referenceId: 'po-1',
      actorId: 'user-1',
      idempotencyKey: 'stock:mat-1:IN:PURCHASE_RECEIPT:purchase_order:po-1:5:unit',
    }, client)).rejects.toThrow(/reused with a? different payload|conflicting payload/i);
  });

  it('treats a duplicate insert race as an idempotent replay instead of a second ledger mutation', async () => {
    const existing = {
      id: 'mov-existing',
      materialId: 'mat-1',
      inventoryItemId: null,
      direction: 'IN',
      type: 'PURCHASE_RECEIPT',
      quantity: 5,
      unit: 'unit',
      referenceType: 'purchase_order',
      referenceId: 'po-1',
      idempotencyKey: 'stock:mat-1:IN:PURCHASE_RECEIPT:purchase_order:po-1:5:unit',
    };
    const client = {
      stockMovement: {
        findUnique: vi.fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existing),
        create: vi.fn().mockRejectedValue(new Prisma.PrismaClientKnownRequestError('duplicate key', { code: 'P2002', clientVersion: '1.0.0' })),
      },
    } as any;

    const result = await createStockMovementRecord({
      materialId: 'mat-1',
      direction: 'IN',
      type: 'PURCHASE_RECEIPT',
      quantity: 5,
      unit: 'unit',
      referenceType: 'purchase_order',
      referenceId: 'po-1',
      actorId: 'user-1',
    }, client);

    expect(result).toEqual(existing);
    expect(client.stockMovement.create).toHaveBeenCalledTimes(1);
  });
});
