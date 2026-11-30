import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth-helpers';
import { prisma } from '@/lib/prisma';
import { logger, logApiError, createErrorResponse } from '@/lib/logger';

export async function GET(request: NextRequest) {
  try {
    const { user, error } = await requireRole(['ADMIN', 'MANAGER']);
    if (error) return error;

    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period') || '30days';
    const groupBy = searchParams.get('groupBy') || 'day';

    logger.info('API:Stats', 'Fetching revenue stats', { userId: user.id, period, groupBy });

    const now = new Date();
    const startDate = new Date();

    switch (period) {
      case '7days':
        startDate.setDate(now.getDate() - 7);
        break;
      case '30days':
        startDate.setDate(now.getDate() - 30);
        break;
      case '90days':
        startDate.setDate(now.getDate() - 90);
        break;
      case 'year':
        startDate.setFullYear(now.getFullYear() - 1);
        break;
      default:
        startDate.setDate(now.getDate() - 30);
    }

    const allowedStatuses = ['IN_PRODUCTION', 'QUALITY_CHECK', 'READY_FOR_DELIVERY', 'DELIVERED'] as const;

    const orders = await prisma.order.findMany({
      where: {
        createdAt: {
          gte: startDate,
          lte: now,
        },
        status: {
          in: [...allowedStatuses],
        },
      },
      select: {
        id: true,
        totalPrice: true,
        createdAt: true,
        status: true,
      },
    });

    const revenueByPeriod: Record<string, number> = {};
    const ordersByPeriod: Record<string, number> = {};

    for (const order of orders) {
      let key = '';
      const date = new Date(order.createdAt);

      switch (groupBy) {
        case 'day':
          key = date.toISOString().split('T')[0];
          break;
        case 'week': {
          const weekStart = new Date(date);
          weekStart.setDate(date.getDate() - date.getDay());
          key = weekStart.toISOString().split('T')[0];
          break;
        }
        case 'month':
          key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
          break;
        default:
          key = date.toISOString().split('T')[0];
          break;
      }

      const revenueValue = Number(order.totalPrice ?? 0);
      revenueByPeriod[key] = (revenueByPeriod[key] || 0) + revenueValue;
      ordersByPeriod[key] = (ordersByPeriod[key] || 0) + 1;
    }

    const totalRevenue = orders.reduce((sum, order) => sum + Number(order.totalPrice ?? 0), 0);
    const totalOrders = orders.length;
    const averageOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;

    const chartData = Object.keys(revenueByPeriod)
      .sort()
      .map((key) => ({
        period: key,
        revenue: revenueByPeriod[key],
        orders: ordersByPeriod[key],
      }));

    return NextResponse.json({
      summary: {
        totalRevenue,
        totalOrders,
        averageOrderValue,
        period,
        startDate,
        endDate: now,
      },
      chartData,
    });
  } catch (error) {
    logApiError('API:Stats', error);
    return createErrorResponse('Failed to fetch revenue stats', 500);
  }
}

