import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OrderStatus } from '@prisma/client';
import { createIntegrationPrismaClient } from '@/test/integration-prisma';
import { lockOrderForPricingMutation } from '@/modules/orders/application/orderPricingLock';

const describeIfDatabase = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeIfDatabase('order pricing lock against PostgreSQL row locks', () => {
  let client: ReturnType<typeof createIntegrationPrismaClient>;

  beforeAll(() => {
    client = createIntegrationPrismaClient();
  });

  afterAll(async () => {
    await client.close();
  });

  it('serializes concurrent pricing mutations while the order remains in PENDING', async () => {
    const startedAt = Date.now();
    const category = await client.prisma.category.create({
      data: {
        name: `pricing-lock-${Date.now()}`,
        slug: `pricing-lock-${Date.now()}`,
      },
    });

    const product = await client.prisma.product.create({
      data: {
        name: `Pricing Lock Product ${Date.now()}`,
        slug: `pricing-lock-product-${Date.now()}`,
        categoryId: category.id,
        price: '10.00',
      },
    });

    const order = await client.prisma.order.create({
      data: {
        customerName: 'Concurrency Tester',
        customerEmail: 'concurrency@test.local',
        status: OrderStatus.PENDING,
        totalPrice: '0.00',
      },
    });

    const firstMutation = client.prisma.$transaction(async (tx) => {
      return lockOrderForPricingMutation(tx, order.id, async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        await tx.orderItem.create({
          data: {
            orderId: order.id,
            productId: product.id,
            quantity: 2,
            unitPrice: '10.00',
            lineTotal: '20.00',
          },
        });

        await tx.order.update({
          where: { id: order.id },
          data: { totalPrice: '20.00' },
        });

        return 'first';
      });
    });

    const secondMutation = client.prisma.$transaction(async (tx) => {
      return lockOrderForPricingMutation(tx, order.id, async () => {
        await tx.orderItem.create({
          data: {
            orderId: order.id,
            productId: product.id,
            quantity: 1,
            unitPrice: '10.00',
            lineTotal: '10.00',
          },
        });

        await tx.order.update({
          where: { id: order.id },
          data: { totalPrice: '30.00' },
        });

        return 'second';
      });
    });

    const [first, second] = await Promise.all([firstMutation, secondMutation]);
    expect(new Set([first, second])).toEqual(new Set(['first', 'second']));
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(150);

    const persisted = await client.prisma.order.findUnique({
      where: { id: order.id },
      include: { orderItems: true },
    });

    expect(persisted?.status).toBe(OrderStatus.PENDING);
    expect(Number(persisted?.totalPrice ?? 0)).toBe(30);
  });
});
