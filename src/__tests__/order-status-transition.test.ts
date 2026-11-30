import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { OrderStatus, PaymentStatus } from '@prisma/client';
import { canTransitionOrderStatus, applyOrderStatusTransition } from '@/lib/order-status-transitions';

const prismaMock = vi.hoisted(() => ({
  order: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  $transaction: vi.fn(),
}));

vi.mock('next-auth', () => ({
  getServerSession: vi.fn().mockResolvedValue({
    user: { id: 'admin-1', role: 'ADMIN', email: 'admin@test.local' },
  }),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: prismaMock,
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  logApiError: vi.fn(),
  createErrorResponse: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
}));

vi.mock('@/lib/email', () => ({
  sendOrderStatusUpdateEmail: vi.fn().mockResolvedValue(undefined),
}));

import { POST } from '@/app/api/orders/[id]/update-status/route';

describe('Order status transition validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.order.findUnique.mockReset();
    prismaMock.order.update.mockReset();
    prismaMock.$transaction.mockReset();
  });

  it('rejects invalid transitions like PENDING → DELIVERED', async () => {
    prismaMock.order.findUnique.mockResolvedValue({
      id: 'order-1',
      orderNumber: 'ORD-1',
      customerName: 'Client',
      customerEmail: 'client@test.local',
      status: 'PENDING',
      trackingNumber: null,
      paymentStatus: 'PENDING',
    });

    prismaMock.$transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => callback({
      $queryRaw: vi.fn().mockResolvedValue([
        { id: 'order-1', status: OrderStatus.PENDING, paymentStatus: PaymentStatus.PENDING },
      ]),
      order: {
        update: prismaMock.order.update,
      },
    }));

    const response = await POST(
      new NextRequest('http://localhost/api/orders/order-1/update-status', {
        method: 'POST',
        body: JSON.stringify({ status: 'DELIVERED' }),
        headers: { 'Content-Type': 'application/json' },
      }),
      { params: Promise.resolve({ id: 'order-1' }) } as unknown as { params: Promise<{ id: string }> }
    );

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toMatch(/Invalid transition|tranziție/i);
    expect(prismaMock.order.update).not.toHaveBeenCalled();
  });

  it('allows the explicitly supported transition flow', () => {
    expect(canTransitionOrderStatus(OrderStatus.PENDING, OrderStatus.IN_PREPRODUCTION, PaymentStatus.PAID)).toBe(true);
    expect(canTransitionOrderStatus(OrderStatus.IN_PREPRODUCTION, OrderStatus.IN_PRODUCTION, PaymentStatus.PAID)).toBe(true);
    expect(canTransitionOrderStatus(OrderStatus.READY_FOR_DELIVERY, OrderStatus.DELIVERED, PaymentStatus.PAID)).toBe(true);
  });

  it('rejects payment-gated transitions when payment is not completed', () => {
    expect(canTransitionOrderStatus(OrderStatus.PENDING, OrderStatus.IN_PRODUCTION, PaymentStatus.PENDING)).toBe(false);
    expect(canTransitionOrderStatus(OrderStatus.PENDING, OrderStatus.IN_PRODUCTION, PaymentStatus.FAILED)).toBe(false);
  });

  it('blocks direct bypasses after a status has already moved forward', async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([
        { id: 'order-2', status: OrderStatus.READY_FOR_DELIVERY, paymentStatus: PaymentStatus.PAID },
      ]),
      order: { update: vi.fn() },
    };

    await expect(
      applyOrderStatusTransition({
        orderId: 'order-2',
        nextStatus: OrderStatus.PENDING,
        paymentStatus: PaymentStatus.PAID,
        tx: tx as unknown as Parameters<typeof applyOrderStatusTransition>[0]['tx'],
      })
    ).rejects.toThrow('Invalid transition');

    expect(tx.order.update).not.toHaveBeenCalled();
  });

  it('throws when the order no longer exists during the transaction lock', async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      order: { update: vi.fn() },
    };

    await expect(
      applyOrderStatusTransition({
        orderId: 'missing-order',
        nextStatus: OrderStatus.IN_PRODUCTION,
        paymentStatus: PaymentStatus.PAID,
        tx: tx as unknown as Parameters<typeof applyOrderStatusTransition>[0]['tx'],
      })
    ).rejects.toThrow('ORDER_NOT_FOUND');
  });
});
