import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';

import { transitionOrderStatus } from '@/modules/orders/application/transitionOrderStatus';
import { createIntegrationPrismaClient } from '@/test/integration-prisma';

const describeIfDatabase = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeIfDatabase('order status lifecycle against PostgreSQL row locks', () => {
  let client: ReturnType<typeof createIntegrationPrismaClient>;

  beforeAll(() => {
    client = createIntegrationPrismaClient();
  });

  afterAll(async () => {
    await client.close();
  });

  it('persists only one conflicting transition when concurrent updates race for the same order lock', async () => {
    const order = await client.prisma.order.create({
      data: {
        customerName: `Order Lifecycle Lock ${Date.now()}`,
        customerEmail: `order-lifecycle-${Date.now()}@example.test`,
        status: OrderStatus.PENDING,
        paymentStatus: PaymentStatus.PAID,
        totalPrice: new Prisma.Decimal('100.00'),
      },
      select: { id: true },
    });

    const first = client.prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM orders
        WHERE id = ${order.id}
        FOR UPDATE
      `;

      await new Promise((resolve) => setTimeout(resolve, 150));

      return transitionOrderStatus({
        orderId: order.id,
        currentStatus: OrderStatus.PENDING,
        nextStatus: OrderStatus.CANCELLED,
        paymentStatus: PaymentStatus.PAID,
        tx,
      });
    });

    const second = client.prisma.$transaction(async (tx) => {
      return transitionOrderStatus({
        orderId: order.id,
        currentStatus: OrderStatus.PENDING,
        nextStatus: OrderStatus.IN_DESIGN,
        paymentStatus: PaymentStatus.PAID,
        tx,
      });
    });

    const results = await Promise.allSettled([first, second]);
    const fulfilled = results.filter((item) => item.status === 'fulfilled');
    const rejected = results.filter((item) => item.status === 'rejected') as Array<PromiseRejectedResult>;

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String(rejected[0]?.reason?.message ?? rejected[0]?.reason)).toMatch(/Invalid transition/i);

    const persisted = await client.prisma.order.findUnique({
      where: { id: order.id },
      select: { status: true },
    });

    expect(persisted?.status).toBe(OrderStatus.CANCELLED);
  });

  it('rolls back status mutation when a genuine error is raised after the transition inside the same transaction', async () => {
    const order = await client.prisma.order.create({
      data: {
        customerName: `Order Lifecycle Rollback ${Date.now()}`,
        customerEmail: `order-lifecycle-rollback-${Date.now()}@example.test`,
        status: OrderStatus.PENDING,
        paymentStatus: PaymentStatus.PAID,
        totalPrice: new Prisma.Decimal('50.00'),
      },
      select: { id: true },
    });

    await expect(
      client.prisma.$transaction(async (tx) => {
        await transitionOrderStatus({
          orderId: order.id,
          currentStatus: OrderStatus.PENDING,
          nextStatus: OrderStatus.IN_PREPRODUCTION,
          paymentStatus: PaymentStatus.PAID,
          tx,
        });

        throw new Error('forced rollback after transition');
      })
    ).rejects.toThrow('forced rollback after transition');

    const persisted = await client.prisma.order.findUnique({
      where: { id: order.id },
      select: { status: true },
    });

    expect(persisted?.status).toBe(OrderStatus.PENDING);
  });
});
