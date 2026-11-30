import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isPurchaseOrderReceivingBackendDelegationEnabled,
  receivePurchaseOrderFromBackend,
} from '@/modules/purchasing/infrastructure/purchaseOrderReceivingBackendClient';

describe('purchase order receiving backend client', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('returns false when the backend delegation flag is not enabled', () => {
    delete process.env.PURCHASE_ORDER_RECEIVING_BACKEND_DELEGATION;
    expect(isPurchaseOrderReceivingBackendDelegationEnabled()).toBe(false);
  });

  it('returns a structured error when the backend request fails', async () => {
    process.env.PURCHASE_ORDER_RECEIVING_BACKEND_DELEGATION = 'true';
    process.env.PURCHASE_ORDER_RECEIVING_BACKEND_BASE_URL = 'http://127.0.0.1:4100';
    process.env.PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN = 'local-dev-secret';

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: { get: vi.fn().mockReturnValue('application/json') },
      text: vi.fn().mockResolvedValue(JSON.stringify({ error: 'Missing or invalid backend token.' })),
    }));

    const result = await receivePurchaseOrderFromBackend({
      purchaseOrderId: 'po-1',
      receivedQuantities: [{ materialId: 'mat-1', quantity: 5, unit: 'pcs' }],
      actorUserId: 'admin-user',
    });

    expect(result.ok).toBe(false);
    if (result.ok) {
      expect.fail('result should be a failure');
    }
    expect(result.status).toBe(401);
    expect(result.error).toContain('backend token');
  });
});
