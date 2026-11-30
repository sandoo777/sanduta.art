import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next-auth', () => ({
  getServerSession: vi.fn(async () => ({ user: { id: 'admin-1', role: 'ADMIN' } })),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    order: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

import { GET } from '@/app/api/admin/orders/route';
import { prisma } from '@/lib/prisma';

describe('CRM-040 admin orders queue API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.order.count).mockResolvedValue(0);
    vi.mocked(prisma.order.findMany).mockResolvedValue([]);
  });

  it('searches number and phone and applies assignee/deadline filters', async () => {
    const req = new NextRequest(
      'http://localhost/api/admin/orders?search=069000&assignedTo=unassigned&deadline=overdue&status=PENDING&limit=100'
    );

    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(prisma.order.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        assignedToUserId: null,
        dueDate: expect.objectContaining({ lt: expect.any(Date) }),
        status: 'PENDING',
        OR: expect.arrayContaining([
          expect.objectContaining({ orderNumber: expect.objectContaining({ contains: '069000' }) }),
          expect.objectContaining({ customerPhone: expect.objectContaining({ contains: '069000' }) }),
        ]),
      }),
    });
  });

  it('preserves ADMIN/MANAGER authorization contract', async () => {
    const req = new NextRequest('http://localhost/api/admin/orders?limit=20');
    const res = await GET(req);

    expect(res.status).toBe(200);
  });

  it('supports full reset and combined status/deadline/assignee filters', async () => {
    const resetReq = new NextRequest('http://localhost/api/admin/orders?limit=100');
    const resetRes = await GET(resetReq);
    expect(resetRes.status).toBe(200);

    vi.mocked(prisma.order.count).mockClear();

    const combinedReq = new NextRequest(
      'http://localhost/api/admin/orders?search=ORD&status=IN_PRODUCTION&assignedTo=operator-1&deadline=today&limit=100'
    );
    await GET(combinedReq);

    expect(prisma.order.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        status: 'IN_PRODUCTION',
        assignedToUserId: 'operator-1',
        dueDate: expect.objectContaining({ gte: expect.any(Date), lte: expect.any(Date) }),
        OR: expect.arrayContaining([
          expect.objectContaining({ orderNumber: expect.objectContaining({ contains: 'ORD' }) }),
          expect.objectContaining({ customerName: expect.objectContaining({ contains: 'ORD' }) }),
        ]),
      }),
    });
  });
});
