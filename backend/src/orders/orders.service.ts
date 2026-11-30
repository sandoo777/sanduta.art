import { Injectable } from '@nestjs/common';
import { PrismaClient, type OrderStatus } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

import { transitionOrderStatus } from '../../../src/modules/orders/application/transitionOrderStatus';

const backendPool = new Pool({
  connectionString:
    process.env.TEST_DATABASE_URL ??
    process.env.DATABASE_URL ??
    'postgresql://postgres:password@127.0.0.1:5432/sanduta',
});

const prisma = new PrismaClient({ adapter: new PrismaPg(backendPool) });

export type TransitionOrderStatusPilotInput = {
  orderId: string;
  status: OrderStatus;
};

@Injectable()
export class OrdersService {
  async validateDelegatedUser(userId: string, email?: string | null) {
    const dbUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true, active: true },
    });

    if (!dbUser || !dbUser.active || !['ADMIN', 'MANAGER'].includes(dbUser.role)) {
      return { ok: false as const, status: 403, error: 'Delegated identity role is no longer authorized for this operation.' };
    }

    if (dbUser.email && email && dbUser.email.toLowerCase() !== email.toLowerCase()) {
      return { ok: false as const, status: 403, error: 'Delegated identity email does not match the current account.' };
    }

    return { ok: true as const, user: dbUser };
  }

  async transitionStatus(input: TransitionOrderStatusPilotInput) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.order.findUnique({
          where: { id: input.orderId },
          select: { id: true, status: true, paymentStatus: true },
        });

        if (!existing) {
          return { ok: false as const, status: 404, error: 'Order not found' };
        }

        await transitionOrderStatus({
          orderId: input.orderId,
          currentStatus: existing.status,
          nextStatus: input.status,
          paymentStatus: existing.paymentStatus,
          tx,
        });

        const updated = await tx.order.update({
          where: { id: input.orderId },
          data: {},
          select: {
            id: true,
            status: true,
            updatedAt: true,
          },
        });

        return { ok: true as const, order: updated };
      });

      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update order status';

      if (message.includes('Invalid transition from')) {
        return { ok: false as const, status: 400, error: message };
      }

      if (message === 'ORDER_NOT_FOUND') {
        return { ok: false as const, status: 404, error: 'Order not found' };
      }

      return { ok: false as const, status: 500, error: 'Failed to update order status' };
    }
  }
}
