import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { Prisma, UserRole } from '@prisma/client';

import { createIntegrationPrismaClient } from '@/test/integration-prisma';
import { getTestDatabaseConfig } from '@/test/test-db';

const authState = vi.hoisted(() => ({
  operator: {
    id: '',
    email: '',
    role: 'OPERATOR' as UserRole,
  },
}));

vi.mock('@/lib/auth-helpers', () => ({
  requireRole: vi.fn(async () => ({
    user: {
      id: authState.operator.id,
      email: authState.operator.email,
      role: authState.operator.role,
    },
    error: null,
  })),
}));

vi.mock('next-auth', () => ({
  getServerSession: vi.fn(async () => ({
    user: {
      id: 'offline-e2e-admin',
      email: 'offline-e2e-admin@sanduta.test',
      role: 'ADMIN',
    },
  })),
}));

import { POST as postQuote } from '@/app/api/operator/orders/quote/route';
import { POST as postQuickCreate } from '@/app/api/operator/orders/quick-create/route';
import { GET as getAdminOrders } from '@/app/api/admin/orders/route';
import { POST as postProductionJob } from '@/app/api/admin/production/route';

const runE2E = process.env.RUN_OFFLINE_ORDER_E2E === 'true' && !!process.env.TEST_DATABASE_URL;
const describeE2E = runE2E ? describe : describe.skip;

describeE2E('offline order flow e2e (postgres)', () => {
  let client: ReturnType<typeof createIntegrationPrismaClient>;

  const runId = `offline-e2e-${Date.now()}`;
  const ids = {
    operatorUserId: '',
    secondOperatorUserId: '',
    customerId: '',
    categoryId: '',
    productId: '',
    orderIds: [] as string[],
    productionJobIds: [] as string[],
  };

  beforeAll(async () => {
    const testDb = getTestDatabaseConfig(process.env.TEST_DATABASE_URL);
    if (testDb.host !== '127.0.0.1') {
      throw new Error(`E2E blocked: host must be 127.0.0.1, got ${testDb.host}`);
    }
    if (testDb.port !== '5434') {
      throw new Error(`E2E blocked: port must be 5434, got ${testDb.port}`);
    }
    if (testDb.databaseName !== 'sanduta_test') {
      throw new Error(`E2E blocked: database must be sanduta_test, got ${testDb.databaseName}`);
    }
    if (testDb.username !== 'sanduta_test_user') {
      throw new Error(`E2E blocked: username must be sanduta_test_user, got ${testDb.username}`);
    }

    client = createIntegrationPrismaClient();

    const identityRows = await client.prisma.$queryRaw<Array<{ ok: boolean }>>`
      SELECT sanduta_security.assert_test_cluster_identity() AS ok
    `;
    if (!identityRows[0]?.ok) {
      throw new Error('E2E blocked: sanduta_security.assert_test_cluster_identity() returned false.');
    }

    const operator = await client.prisma.user.create({
      data: {
        name: `Offline E2E Operator ${runId}`,
        email: `${runId}-operator@sanduta.test`,
        password: 'e2e-temp-password',
        role: 'OPERATOR',
        active: true,
      },
      select: { id: true, email: true },
    });

    ids.operatorUserId = operator.id;
    authState.operator.id = operator.id;
    authState.operator.email = operator.email;

    const secondOperator = await client.prisma.user.create({
      data: {
        name: `Offline E2E Operator 2 ${runId}`,
        email: `${runId}-operator-2@sanduta.test`,
        password: 'e2e-temp-password',
        role: 'OPERATOR',
        active: true,
      },
      select: { id: true },
    });
    ids.secondOperatorUserId = secondOperator.id;

    const customer = await client.prisma.customer.create({
      data: {
        name: `Offline E2E Customer ${runId}`,
        email: `${runId}-customer@sanduta.test`,
        phone: '37360000001',
        source: 'OFFLINE',
      },
      select: { id: true },
    });
    ids.customerId = customer.id;

    const category = await client.prisma.category.create({
      data: {
        name: `Offline E2E Category ${runId}`,
        slug: `offline-e2e-category-${runId}`,
      },
      select: { id: true },
    });
    ids.categoryId = category.id;

    const product = await client.prisma.product.create({
      data: {
        name: `Offline E2E Product ${runId}`,
        slug: `offline-e2e-product-${runId}`,
        categoryId: category.id,
        price: new Prisma.Decimal('15.50'),
        active: true,
      },
      select: { id: true },
    });
    ids.productId = product.id;
  });

  afterAll(async () => {
    if (!client) return;

    try {
      if (ids.orderIds.length > 0) {
        await client.prisma.productionJob.deleteMany({ where: { orderId: { in: ids.orderIds } } });
        await client.prisma.order.deleteMany({ where: { id: { in: ids.orderIds } } });
      }

      if (ids.productId) {
        await client.prisma.product.deleteMany({ where: { id: ids.productId } });
      }

      if (ids.categoryId) {
        await client.prisma.category.deleteMany({ where: { id: ids.categoryId } });
      }

      if (ids.customerId) {
        await client.prisma.customer.deleteMany({ where: { id: ids.customerId } });
      }

      if (ids.secondOperatorUserId) {
        await client.prisma.user.deleteMany({ where: { id: ids.secondOperatorUserId } });
      }

      if (ids.operatorUserId) {
        await client.prisma.user.deleteMany({ where: { id: ids.operatorUserId } });
      }
    } finally {
      await client.close();
    }
  });

  it('covers quote -> quick-create -> order list -> production with duplicate prevention', async () => {
    const quoteResponse = await postQuote(
      new NextRequest('http://localhost/api/operator/orders/quote', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          items: [{ productId: ids.productId, quantity: 2 }],
        }),
      })
    );

    expect(quoteResponse.status).toBe(200);
    const quote = await quoteResponse.json() as { total: number; currency: string; items: Array<{ lineTotal: number }> };
    expect(quote.total).toBe(31);
    expect(quote.currency).toBe('MDL');
    expect(quote.items[0]?.lineTotal).toBe(31);

    const requestBody = {
      customerId: ids.customerId,
      channel: 'PHONE',
      productionNotes: `E2E reliability ${runId}`,
      items: [{ productId: ids.productId, quantity: 2 }],
    };

    const quickCreateResponse = await postQuickCreate(
      new NextRequest('http://localhost/api/operator/orders/quick-create', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-idempotency-key': `offline-e2e-key-${runId}`,
        },
        body: JSON.stringify(requestBody),
      })
    );

    expect(quickCreateResponse.status).toBe(201);
    const quickCreatePayload = await quickCreateResponse.json() as { orderId: string; replayed: boolean };
    ids.orderIds.push(quickCreatePayload.orderId);
    expect(quickCreatePayload.replayed).toBe(false);

    const persisted = await client.prisma.order.findUnique({
      where: { id: quickCreatePayload.orderId },
      include: { orderItems: true },
    });

    expect(persisted).not.toBeNull();
    expect(persisted?.source).toBe('OFFLINE');
    expect(persisted?.status).toBe('PENDING');
    expect(Number(persisted?.totalPrice ?? 0)).toBe(31);
    expect(persisted?.orderItems.length).toBe(1);
    expect(persisted?.internalNotes ?? '').toContain(`E2E reliability ${runId}`);

    const replayResponse = await postQuickCreate(
      new NextRequest('http://localhost/api/operator/orders/quick-create', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-idempotency-key': `offline-e2e-key-${runId}`,
        },
        body: JSON.stringify(requestBody),
      })
    );

    expect(replayResponse.status).toBe(200);
    const replayPayload = await replayResponse.json() as { orderId: string; replayed: boolean };
    expect(replayPayload.replayed).toBe(true);
    expect(replayPayload.orderId).toBe(quickCreatePayload.orderId);

    const mismatchResponse = await postQuickCreate(
      new NextRequest('http://localhost/api/operator/orders/quick-create', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-idempotency-key': `offline-e2e-key-${runId}`,
        },
        body: JSON.stringify({
          ...requestBody,
          items: [{ productId: ids.productId, quantity: 3 }],
        }),
      })
    );

    expect(mismatchResponse.status).toBe(409);

    const concurrentKey = `offline-e2e-concurrent-${runId}`;
    const [concurrentA, concurrentB] = await Promise.all([
      postQuickCreate(
        new NextRequest('http://localhost/api/operator/orders/quick-create', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-idempotency-key': concurrentKey,
          },
          body: JSON.stringify({
            customerId: ids.customerId,
            channel: 'PHONE',
            productionNotes: `E2E concurrency ${runId}`,
            items: [{ productId: ids.productId, quantity: 1 }],
          }),
        })
      ),
      postQuickCreate(
        new NextRequest('http://localhost/api/operator/orders/quick-create', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-idempotency-key': concurrentKey,
          },
          body: JSON.stringify({
            customerId: ids.customerId,
            channel: 'PHONE',
            productionNotes: `E2E concurrency ${runId}`,
            items: [{ productId: ids.productId, quantity: 1 }],
          }),
        })
      ),
    ]);

    expect([200, 201]).toContain(concurrentA.status);
    expect([200, 201]).toContain(concurrentB.status);

    const concurrentPayloadA = await concurrentA.json() as { orderId: string };
    const concurrentPayloadB = await concurrentB.json() as { orderId: string };
    expect(concurrentPayloadA.orderId).toBe(concurrentPayloadB.orderId);
    ids.orderIds.push(concurrentPayloadA.orderId);

    const uniqueKeyA = `offline-e2e-unique-a-${runId}`;
    const uniqueKeyB = `offline-e2e-unique-b-${runId}`;
    const uniqueResults = await Promise.all([
      postQuickCreate(
        new NextRequest('http://localhost/api/operator/orders/quick-create', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-idempotency-key': uniqueKeyA,
          },
          body: JSON.stringify({
            customerId: ids.customerId,
            channel: 'PHONE',
            productionNotes: `E2E unique A ${runId}`,
            items: [{ productId: ids.productId, quantity: 1 }],
          }),
        })
      ),
      postQuickCreate(
        new NextRequest('http://localhost/api/operator/orders/quick-create', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-idempotency-key': uniqueKeyB,
          },
          body: JSON.stringify({
            customerId: ids.customerId,
            channel: 'EMAIL',
            productionNotes: `E2E unique B ${runId}`,
            items: [{ productId: ids.productId, quantity: 1 }],
          }),
        })
      ),
    ]);

    expect(uniqueResults[0].status).toBe(201);
    expect(uniqueResults[1].status).toBe(201);
    const uniquePayloadA = await uniqueResults[0].json() as { orderId: string; orderNumber: string };
    const uniquePayloadB = await uniqueResults[1].json() as { orderId: string; orderNumber: string };

    expect(uniquePayloadA.orderId).not.toBe(uniquePayloadB.orderId);
    expect(uniquePayloadA.orderNumber).not.toBe(uniquePayloadB.orderNumber);
    ids.orderIds.push(uniquePayloadA.orderId, uniquePayloadB.orderId);

    authState.operator.id = ids.secondOperatorUserId;
    authState.operator.email = `${runId}-operator-2@sanduta.test`;
    const unauthorizedReplay = await postQuickCreate(
      new NextRequest('http://localhost/api/operator/orders/quick-create', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-idempotency-key': `offline-e2e-key-${runId}`,
        },
        body: JSON.stringify(requestBody),
      })
    );

    expect(unauthorizedReplay.status).toBe(403);
    authState.operator.id = ids.operatorUserId;
    authState.operator.email = `${runId}-operator@sanduta.test`;

    const listResponse = await getAdminOrders(
      new NextRequest('http://localhost/api/admin/orders?limit=50')
    );

    expect(listResponse.status).toBe(200);
    const listPayload = await listResponse.json() as { orders: Array<{ id: string }> };
    expect(listPayload.orders.some((order) => order.id === quickCreatePayload.orderId)).toBe(true);

    const productionResponse = await postProductionJob(
      new NextRequest('http://localhost/api/admin/production', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          orderId: quickCreatePayload.orderId,
          productId: ids.productId,
          name: `Offline E2E Job ${runId}`,
          priority: 'NORMAL',
        }),
      })
    );

    expect(productionResponse.status).toBe(201);
    const productionPayload = await productionResponse.json() as { id: string };
    ids.productionJobIds.push(productionPayload.id);
  });
});
