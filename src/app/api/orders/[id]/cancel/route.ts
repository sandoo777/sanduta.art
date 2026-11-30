import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-helpers';
import { applyOrderStatusTransition } from '@/lib/order-status-transitions';

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, error } = await requireAuth();
  if (error) {
    return error;
  }

  try {
    const { id } = await params;

    const order = await prisma.order.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        status: true,
        paymentStatus: true,
      },
    });

    if (!order) {
      return NextResponse.json(
        { error: 'Order not found' },
        { status: 404 }
      );
    }

    if (order.userId && order.userId !== user.id) {
      return NextResponse.json(
        { error: 'Forbidden' },
        { status: 403 }
      );
    }

    if (order.status === 'DELIVERED') {
      return NextResponse.json(
        { error: 'Delivered orders cannot be cancelled' },
        { status: 409 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      await applyOrderStatusTransition({
        orderId: id,
        nextStatus: 'CANCELLED',
        paymentStatus: order.paymentStatus,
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
    return NextResponse.json(
      { error: 'Failed to cancel order' },
      { status: 500 }
    );
  }
}
