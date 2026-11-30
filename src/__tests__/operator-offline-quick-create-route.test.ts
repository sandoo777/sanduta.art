import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { buildOfflineOrderPayloadSignature } from '@/modules/orders/offlineQuickOrder';

const requireRoleMock = vi.fn();
const customerFindUniqueMock = vi.fn();
const productFindManyMock = vi.fn();
const orderCreateMock = vi.fn();
const orderFindFirstMock = vi.fn();
const queryRawMock = vi.fn();
const executeRawMock = vi.fn();
const transactionMock = vi.fn();

vi.mock('@/lib/auth-helpers', () => ({
  requireRole: (...args: unknown[]) => requireRoleMock(...args),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    $transaction: (...args: unknown[]) => transactionMock(...args),
    customer: {
      findUnique: (...args: unknown[]) => customerFindUniqueMock(...args),
    },
    product: {
      findMany: (...args: unknown[]) => productFindManyMock(...args),
    },
    order: {
      findFirst: (...args: unknown[]) => orderFindFirstMock(...args),
      create: (...args: unknown[]) => orderCreateMock(...args),
    },
  },
}));

import { POST } from '@/app/api/operator/orders/quick-create/route';

describe('operator quick-create route', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    transactionMock.mockImplementation(async (callback: (tx: any) => Promise<unknown>) => callback({
      $queryRaw: queryRawMock,
      $executeRaw: executeRawMock,
      order: {
        findFirst: orderFindFirstMock,
        create: orderCreateMock,
      },
    }));

    queryRawMock.mockResolvedValue([{ locked: 1 }]);
    executeRawMock.mockResolvedValue(1);
    orderFindFirstMock.mockResolvedValue(null);
  });

  it('returns role error when unauthorized', async () => {
    requireRoleMock.mockResolvedValue({ user: null, error: new Response(null, { status: 403 }) });

    const req = new NextRequest('http://localhost/api/operator/orders/quick-create', {
      method: 'POST',
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it('creates offline order for operator role with server-side pricing', async () => {
    requireRoleMock.mockResolvedValue({
      user: { id: 'user-1', email: 'operator@test.local', role: 'OPERATOR' },
      error: null,
    });

    customerFindUniqueMock.mockResolvedValue({
      id: 'cust-1',
      name: 'Offline Client',
      email: 'client@test.local',
      phone: '111222',
    });

    productFindManyMock.mockResolvedValue([
      {
        id: 'prod-1',
        name: 'Poster A3',
        price: '10.00',
        variants: [],
      },
    ]);

    orderCreateMock.mockResolvedValue({
      id: 'order-1',
      orderNumber: 'OFF-123',
      totalPrice: '20.00',
      status: 'PENDING',
      customer: { id: 'cust-1', name: 'Offline Client' },
      orderItems: [
        {
          id: 'item-1',
          quantity: 2,
          unitPrice: '10.00',
          lineTotal: '20.00',
          customDescription: null,
          product: { id: 'prod-1', name: 'Poster A3' },
        },
      ],
    });

    const req = new NextRequest('http://localhost/api/operator/orders/quick-create', {
      method: 'POST',
      headers: { 'x-idempotency-key': 'offline-order-key-1' },
      body: JSON.stringify({
        customerId: 'cust-1',
        channel: 'PHONE',
        items: [
          {
            productId: 'prod-1',
            quantity: 2,
          },
        ],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(201);

    const payload = await res.json();
    expect(payload.orderNumber).toBe('OFF-123');

    const createArgs = orderCreateMock.mock.calls[0][0];
    expect(createArgs.data.source).toBe('OFFLINE');
    expect(createArgs.data.channel).toBe('PHONE');
    expect(createArgs.data.totalPrice).toBe(20);
    expect(createArgs.data.internalNotes).toContain('offline-idempotency');
  });

  it('returns existing order for same idempotency key and same payload', async () => {
    requireRoleMock.mockResolvedValue({
      user: { id: 'user-1', email: 'operator@test.local', role: 'OPERATOR' },
      error: null,
    });

    customerFindUniqueMock.mockResolvedValue({
      id: 'cust-1',
      name: 'Offline Client',
      email: 'client@test.local',
      phone: '111222',
    });

    productFindManyMock.mockResolvedValue([
      { id: 'prod-1', name: 'Poster A3', price: '10.00', variants: [] },
    ]);

    const signature = buildOfflineOrderPayloadSignature({
      customerId: 'cust-1',
      channel: 'PHONE',
      dueDate: '',
      productionNotes: 'test',
      items: [{ productId: 'prod-1', quantity: 2 }],
    });

    orderFindFirstMock.mockResolvedValue({
      id: 'order-existing',
      orderNumber: 'OFF-123',
      totalPrice: '20.00',
      status: 'PENDING',
      assignedToUserId: 'user-1',
      internalNotes: `Obs productie: test | [offline-idempotency key=offline-order-key-2;sig=${signature}]`,
      customer: { id: 'cust-1', name: 'Offline Client' },
      orderItems: [],
    });

    const req = new NextRequest('http://localhost/api/operator/orders/quick-create', {
      method: 'POST',
      headers: { 'x-idempotency-key': 'offline-order-key-2' },
      body: JSON.stringify({
        customerId: 'cust-1',
        channel: 'PHONE',
        productionNotes: 'test',
        items: [{ productId: 'prod-1', quantity: 2 }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const payload = await res.json();
    expect(payload.replayed).toBe(true);
    expect(payload.orderId).toBe('order-existing');
    expect(orderCreateMock).not.toHaveBeenCalled();
  });

  it('returns 409 when same idempotency key is reused with different payload', async () => {
    requireRoleMock.mockResolvedValue({
      user: { id: 'user-1', email: 'operator@test.local', role: 'OPERATOR' },
      error: null,
    });

    customerFindUniqueMock.mockResolvedValue({
      id: 'cust-1',
      name: 'Offline Client',
      email: 'client@test.local',
      phone: '111222',
    });

    productFindManyMock.mockResolvedValue([
      { id: 'prod-1', name: 'Poster A3', price: '10.00', variants: [] },
    ]);

    orderFindFirstMock.mockResolvedValue({
      id: 'order-existing',
      orderNumber: 'OFF-123',
      totalPrice: '20.00',
      status: 'PENDING',
      assignedToUserId: 'user-1',
      internalNotes: 'Obs productie: old | [offline-idempotency key=offline-order-key-3;sig=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa]',
      customer: { id: 'cust-1', name: 'Offline Client' },
      orderItems: [],
    });

    const req = new NextRequest('http://localhost/api/operator/orders/quick-create', {
      method: 'POST',
      headers: { 'x-idempotency-key': 'offline-order-key-3' },
      body: JSON.stringify({
        customerId: 'cust-1',
        channel: 'PHONE',
        productionNotes: 'new note',
        items: [{ productId: 'prod-1', quantity: 2 }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(409);

    const payload = await res.json();
    expect(payload.code).toBe('IDEMPOTENCY_PAYLOAD_MISMATCH');
    expect(orderCreateMock).not.toHaveBeenCalled();
  });

  it('returns 403 when replay key belongs to another operator', async () => {
    requireRoleMock.mockResolvedValue({
      user: { id: 'user-1', email: 'operator@test.local', role: 'OPERATOR' },
      error: null,
    });

    customerFindUniqueMock.mockResolvedValue({
      id: 'cust-1',
      name: 'Offline Client',
      email: 'client@test.local',
      phone: '111222',
    });

    productFindManyMock.mockResolvedValue([
      { id: 'prod-1', name: 'Poster A3', price: '10.00', variants: [] },
    ]);

    const signature = buildOfflineOrderPayloadSignature({
      customerId: 'cust-1',
      channel: 'PHONE',
      dueDate: '',
      productionNotes: 'test',
      items: [{ productId: 'prod-1', quantity: 2 }],
    });

    orderFindFirstMock.mockResolvedValue({
      id: 'order-existing',
      orderNumber: 'OFF-123',
      totalPrice: '20.00',
      status: 'PENDING',
      assignedToUserId: 'user-2',
      internalNotes: `Obs productie: test | [offline-idempotency key=offline-order-key-4;sig=${signature}]`,
      customer: { id: 'cust-1', name: 'Offline Client' },
      orderItems: [],
    });

    const req = new NextRequest('http://localhost/api/operator/orders/quick-create', {
      method: 'POST',
      headers: { 'x-idempotency-key': 'offline-order-key-4' },
      body: JSON.stringify({
        customerId: 'cust-1',
        channel: 'PHONE',
        productionNotes: 'test',
        items: [{ productId: 'prod-1', quantity: 2 }],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);

    const payload = await res.json();
    expect(payload.code).toBe('IDEMPOTENCY_KEY_FORBIDDEN');
    expect(orderCreateMock).not.toHaveBeenCalled();
  });
});
