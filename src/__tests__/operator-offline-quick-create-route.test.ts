import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const requireRoleMock = vi.fn();
const customerFindUniqueMock = vi.fn();
const productFindManyMock = vi.fn();
const orderCreateMock = vi.fn();

vi.mock('@/lib/auth-helpers', () => ({
  requireRole: (...args: unknown[]) => requireRoleMock(...args),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    customer: {
      findUnique: (...args: unknown[]) => customerFindUniqueMock(...args),
    },
    product: {
      findMany: (...args: unknown[]) => productFindManyMock(...args),
    },
    order: {
      create: (...args: unknown[]) => orderCreateMock(...args),
    },
  },
}));

import { POST } from '@/app/api/operator/orders/quick-create/route';

describe('operator quick-create route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
  });
});
