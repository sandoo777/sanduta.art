import { NextRequest, NextResponse } from 'next/server';
import { OrderStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth-helpers';
import { canTransitionOrderStatus } from '@/lib/order-status-transitions';
import { transitionOrderStatus } from '@/modules/orders/application/transitionOrderStatus';
import {
  isOrdersLifecycleBackendDelegationEnabled,
  transitionOrderStatusFromBackend,
} from '@/modules/orders/infrastructure/orderStatusBackendClient';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, error } = await requireRole(['ADMIN', 'MANAGER']);
  if (error) {
    return error;
  }

  try {
    const { id } = await params;
    const body = await request.json();
    const status = typeof body?.status === 'string' ? body.status : null;

    if (!status || !(status in OrderStatus)) {
      return NextResponse.json(
        { error: 'Invalid order status' },
        { status: 400 }
      );
    }

    if (isOrdersLifecycleBackendDelegationEnabled()) {
      const backendResult = await transitionOrderStatusFromBackend({
        orderId: id,
        status,
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
      });

      if (!backendResult.ok) {
        return NextResponse.json(
          { error: backendResult.error },
          { status: backendResult.status || 503 }
        );
      }

      return NextResponse.json(backendResult.order);
    }

    const existing = await prisma.order.findUnique({
      where: { id },
      select: { id: true, status: true, paymentStatus: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: 'Order not found' },
        { status: 404 }
      );
    }

    if (!canTransitionOrderStatus(existing.status, status as OrderStatus, existing.paymentStatus)) {
      return NextResponse.json(
        { error: `Invalid transition from ${existing.status} to ${status}` },
        { status: 400 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      await transitionOrderStatus({
        orderId: id,
        currentStatus: existing.status,
        nextStatus: status as OrderStatus,
        paymentStatus: existing.paymentStatus,
        tx,
      });

      return tx.order.update({
        where: { id },
        data: {},
        select: {
          id: true,
          status: true,
          updatedAt: true,
        },
      });
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Failed to update order status route', error);
    return NextResponse.json(
      { error: 'Failed to update order status' },
      { status: 500 }
    );
  }
}
