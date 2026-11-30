import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { logger, logApiError, createErrorResponse } from '@/lib/logger';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const orderId = searchParams.get('orderId');
    const email = searchParams.get('email');

    if (!orderId || !email) {
      return createErrorResponse('Order ID and email are required', 400);
    }

    logger.info('API:OrderTrack', 'Tracking order', { orderId, email });

    // Find order with matching email
    const order = await prisma.order.findFirst({
      where: {
        id: orderId,
        customerEmail: email
      },
      include: {
        orderItems: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                images: true
              }
            }
          }
        },
        timeline: {
          orderBy: {
            createdAt: 'asc',
          },
        },
      }
    });

    if (!order) {
      return createErrorResponse('Order not found', 404);
    }

    const statusProgress = [
      'PENDING',
      'IN_PREPRODUCTION',
      'IN_DESIGN',
      'IN_PRODUCTION',
      'IN_PRINTING',
      'QUALITY_CHECK',
      'READY_FOR_DELIVERY',
      'DELIVERED',
    ] as const;

    const currentStatus = order.status;
    const currentStatusIndex = statusProgress.indexOf(currentStatus as (typeof statusProgress)[number]);
    const completedThrough = currentStatusIndex === -1 ? -1 : currentStatusIndex;

    const timeline = [
      {
        status: 'PENDING',
        label: 'Comandă plasată',
        date: order.createdAt,
        completed: true,
      },
      {
        status: 'IN_PRODUCTION',
        label: 'În producție',
        date: order.timeline.find((event) => event.eventType === 'status_change')?.createdAt ?? null,
        completed: completedThrough >= statusProgress.indexOf('IN_PRODUCTION'),
      },
      {
        status: 'READY_FOR_DELIVERY',
        label: 'Pregătită pentru livrare',
        date: null,
        completed: completedThrough >= statusProgress.indexOf('READY_FOR_DELIVERY'),
      },
      {
        status: 'DELIVERED',
        label: 'Livrată',
        date: null,
        completed: currentStatus === 'DELIVERED',
      },
      {
        status: 'CANCELLED',
        label: 'Anulată',
        date: null,
        completed: currentStatus === 'CANCELLED',
      },
    ];

    return NextResponse.json({
      order: {
        id: order.id,
        status: order.status,
        totalPrice: Number(order.totalPrice),
        createdAt: order.createdAt,
        orderItems: order.orderItems,
      },
      timeline
    });
  } catch (error) {
    logApiError('API:OrderTrack', error);
    return createErrorResponse('Failed to track order', 500);
  }
}
