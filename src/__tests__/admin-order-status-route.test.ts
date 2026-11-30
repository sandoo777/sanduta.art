import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  orderFindUnique: vi.fn(),
  transaction: vi.fn(),
  txOrderUpdate: vi.fn(),
  transitionOrderStatus: vi.fn(),
  canTransitionOrderStatus: vi.fn(),
  isDelegationEnabled: vi.fn(),
  transitionOrderStatusFromBackend: vi.fn(),
}));

vi.mock('@/lib/auth-helpers', () => ({
  requireRole: mocks.requireRole,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    order: {
      findUnique: mocks.orderFindUnique,
    },
    $transaction: mocks.transaction,
  },
}));

vi.mock('@/modules/orders/application/transitionOrderStatus', () => ({
  transitionOrderStatus: mocks.transitionOrderStatus,
}));

vi.mock('@/lib/order-status-transitions', () => ({
  canTransitionOrderStatus: mocks.canTransitionOrderStatus,
}));

vi.mock('@/modules/orders/infrastructure/orderStatusBackendClient', () => ({
  isOrdersLifecycleBackendDelegationEnabled: mocks.isDelegationEnabled,
  transitionOrderStatusFromBackend: mocks.transitionOrderStatusFromBackend,
}));

import { PATCH } from '@/app/api/admin/orders/[id]/status/route';

describe('PATCH /api/admin/orders/[id]/status', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.requireRole.mockResolvedValue({
      user: { id: 'admin-1', email: 'admin@test.local', role: 'ADMIN' },
      error: null,
    });

    mocks.orderFindUnique.mockResolvedValue({
      id: 'order-1',
      status: 'PENDING',
      paymentStatus: 'PAID',
    });

    mocks.canTransitionOrderStatus.mockReturnValue(true);
    mocks.transitionOrderStatus.mockResolvedValue({
      id: 'order-1',
      oldStatus: 'PENDING',
      newStatus: 'IN_PREPRODUCTION',
      oldPaymentStatus: 'PAID',
      newPaymentStatus: 'PAID',
    });

    mocks.txOrderUpdate.mockResolvedValue({
      id: 'order-1',
      status: 'IN_PREPRODUCTION',
      updatedAt: '2026-11-11T10:00:00.000Z',
    });

    mocks.transaction.mockImplementation(async (callback: (tx: { order: { update: typeof mocks.txOrderUpdate } }) => Promise<unknown>) => {
      const tx = {
        order: {
          update: mocks.txOrderUpdate,
        },
      };
      return callback(tx);
    });

    mocks.isDelegationEnabled.mockReturnValue(false);
    mocks.transitionOrderStatusFromBackend.mockResolvedValue({
      ok: true,
      order: {
        id: 'order-1',
        status: 'IN_PREPRODUCTION',
        updatedAt: '2026-11-11T10:00:00.000Z',
      },
    });
  });

  it('uses local transition flow when delegation flag is disabled', async () => {
    const response = await PATCH(
      new NextRequest('http://localhost/api/admin/orders/order-1/status', {
        method: 'PATCH',
        body: JSON.stringify({ status: 'IN_PREPRODUCTION' }),
        headers: { 'Content-Type': 'application/json' },
      }),
      { params: Promise.resolve({ id: 'order-1' }) }
    );

    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toEqual({
      id: 'order-1',
      status: 'IN_PREPRODUCTION',
      updatedAt: '2026-11-11T10:00:00.000Z',
    });
    expect(mocks.transitionOrderStatusFromBackend).not.toHaveBeenCalled();
    expect(mocks.transitionOrderStatus).toHaveBeenCalledTimes(1);
  });

  it('delegates to backend when flag is enabled', async () => {
    mocks.isDelegationEnabled.mockReturnValue(true);

    const response = await PATCH(
      new NextRequest('http://localhost/api/admin/orders/order-1/status', {
        method: 'PATCH',
        body: JSON.stringify({ status: 'IN_PREPRODUCTION' }),
        headers: { 'Content-Type': 'application/json' },
      }),
      { params: Promise.resolve({ id: 'order-1' }) }
    );

    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.id).toBe('order-1');
    expect(mocks.transitionOrderStatusFromBackend).toHaveBeenCalledTimes(1);
    expect(mocks.transitionOrderStatus).not.toHaveBeenCalled();
  });

  it('fails closed when delegated backend returns an upstream error', async () => {
    mocks.isDelegationEnabled.mockReturnValue(true);
    mocks.transitionOrderStatusFromBackend.mockResolvedValueOnce({
      ok: false,
      status: 503,
      error: 'Orders lifecycle backend is temporarily unavailable.',
    });

    const response = await PATCH(
      new NextRequest('http://localhost/api/admin/orders/order-1/status', {
        method: 'PATCH',
        body: JSON.stringify({ status: 'IN_PREPRODUCTION' }),
        headers: { 'Content-Type': 'application/json' },
      }),
      { params: Promise.resolve({ id: 'order-1' }) }
    );

    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.error).toContain('temporarily unavailable');
    expect(mocks.transitionOrderStatus).not.toHaveBeenCalled();
  });
});
