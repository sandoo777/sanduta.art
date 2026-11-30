import { describe, expect, it, vi } from 'vitest';

import { receivePurchaseOrder } from '@/modules/purchasing/application/receivePurchaseOrder';

describe('receivePurchaseOrder use case', () => {
  it('updates inventory and the stock movement ledger in one receipt', async () => {
    const inventoryUpsert = vi.fn().mockImplementation(async ({ materialId, quantity }) => ({
      id: 'inv-1',
      materialId,
      quantity,
    }));
    const movementCreate = vi.fn().mockResolvedValue({ id: 'movement-1' });
    const purchaseOrderUpdate = vi.fn().mockResolvedValue({ id: 'po-1', status: 'RECEIVED' });
    const eventCreate = vi.fn().mockResolvedValue({ id: 'event-1' });

    const result = await receivePurchaseOrder(
      {
        purchaseOrderId: 'po-1',
        receivedQuantities: [{ materialId: 'mat-1', quantity: 5 }],
        actorUserId: 'user-1',
      },
      {
        findPurchaseOrderForReceipt: vi.fn().mockResolvedValue({
          id: 'po-1',
          status: 'SENT',
          lines: [{ materialId: 'mat-1', quantity: 5, unit: 'unit' }],
        }),
        recordReceipt: vi.fn().mockImplementation(async (input) => {
          movementCreate(input);
          return inventoryUpsert(input);
        }),
        findExistingMovement: vi.fn().mockResolvedValue(null),
        updatePurchaseOrderStatus: purchaseOrderUpdate,
        createPurchaseOrderEvent: eventCreate,
      }
    );

    expect(result.ok).toBe(true);
    expect(inventoryUpsert).toHaveBeenCalledTimes(1);
    expect(movementCreate).toHaveBeenCalledTimes(1);
    expect(movementCreate.mock.calls[0][0].quantity).toBe(5);
    expect(movementCreate.mock.calls[0][0].materialId).toBe('mat-1');
    expect(purchaseOrderUpdate).toHaveBeenCalledWith('po-1', { status: 'RECEIVED' });
    expect(eventCreate).toHaveBeenCalledWith({
      purchaseOrderId: 'po-1',
      eventType: 'RECEIVED',
      message: expect.stringContaining('inventory updated'),
    });
  });

  it('rejects invalid quantities', async () => {
    const result = await receivePurchaseOrder(
      {
        purchaseOrderId: 'po-1',
        receivedQuantities: [{ materialId: 'mat-1', quantity: 0 }],
        actorUserId: 'user-1',
      },
      {
        findPurchaseOrderForReceipt: vi.fn().mockResolvedValue({
          id: 'po-1',
          status: 'SENT',
          lines: [{ materialId: 'mat-1', quantity: 5, unit: 'unit' }],
        }),
        recordReceipt: vi.fn(),
        findExistingMovement: vi.fn(),
        updatePurchaseOrderStatus: vi.fn(),
        createPurchaseOrderEvent: vi.fn(),
      }
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error('Expected invalid receipt to fail');
    }
    expect(result.status).toBe(400);
    expect(result.error).toContain('Cantitatea');
  });
});
