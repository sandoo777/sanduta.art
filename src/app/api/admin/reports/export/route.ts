import { NextRequest, NextResponse } from 'next/server';
import { OrderStatus, Prisma } from '@prisma/client';
import { requireRole } from '@/lib/auth-helpers';
import { prisma } from '@/lib/prisma';
import { logger, logApiError, createErrorResponse } from '@/lib/logger';

export async function POST(request: NextRequest) {
  try {
    const { user, error } = await requireRole(['ADMIN', 'MANAGER']);
    if (error) return error;

    const body = await request.json();
    const { reportType, format, dateRange } = body;

    if (!reportType || !format) {
      return createErrorResponse('Report type and format are required', 400);
    }

    logger.info('API:Reports', 'Exporting report', {
      userId: user.id,
      reportType,
      format
    });

    let data: OrderReportData[] | ProductReportData[] | RevenueReportData[] | CustomerReportData[] = [];
    let filename = '';

    switch (reportType) {
      case 'orders':
        data = await fetchOrdersReport(dateRange);
        filename = `orders-report-${Date.now()}`;
        break;
      case 'products':
        data = await fetchProductsReport();
        filename = `products-report-${Date.now()}`;
        break;
      case 'revenue':
        data = await fetchRevenueReport(dateRange);
        filename = `revenue-report-${Date.now()}`;
        break;
      case 'customers':
        data = await fetchCustomersReport();
        filename = `customers-report-${Date.now()}`;
        break;
      default:
        return createErrorResponse('Invalid report type', 400);
    }

    let fileContent: string;
    let contentType: string;

    switch (format) {
      case 'csv':
        fileContent = convertToCSV(data as unknown as Array<Record<string, unknown>>);
        contentType = 'text/csv';
        filename += '.csv';
        break;
      case 'json':
        fileContent = JSON.stringify(data, null, 2);
        contentType = 'application/json';
        filename += '.json';
        break;
      default:
        return createErrorResponse('Invalid format', 400);
    }

    return new NextResponse(fileContent, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${filename}"`
      }
    });
  } catch (error) {
    logApiError('API:Reports', error);
    return createErrorResponse('Failed to export report', 500);
  }
}

interface OrderReportData {
  id: string;
  orderNumber: string | null;
  totalPrice: number;
  status: string;
  paymentStatus: string;
  createdAt: Date;
  customer: {
    name: string | null;
    email: string | null;
  } | null;
  items: {
    product: {
      name: string;
      sku: string | null;
    };
  }[];
}

interface ProductReportData {
  id: string;
  name: string;
  sku: string | null;
  price: number;
  active: boolean;
  category: {
    name: string;
  };
  _count: {
    orderItems: number;
  };
}

interface RevenueReportData {
  id: string;
  totalPrice: number | null;
  createdAt: Date;
  status: string;
  customerName: string | null;
}

interface CustomerReportData {
  id: string;
  name: string | null;
  email: string | null;
  createdAt: Date;
  _count: {
    orders: number;
  };
}

interface LegacyOrderItem {
  product?: {
    name?: string | null;
    sku?: string | null;
  } | null;
  name?: string | null;
  sku?: string | null;
}

interface LegacyOrderRecord {
  id: string;
  orderNumber?: string | null;
  totalPrice?: number | string | null;
  total?: number | string | null;
  status: string;
  paymentStatus?: string | null;
  deliveryStatus?: string | null;
  createdAt: Date;
  customer?: {
    name?: string | null;
    email?: string | null;
  } | null;
  customerName?: string | null;
  customerEmail?: string | null;
  orderItems?: LegacyOrderItem[];
  items?: LegacyOrderItem[];
}

interface LegacyProductRecord {
  id: string;
  name: string;
  sku?: string | null;
  price?: number | string | null;
  active?: boolean;
  category?: {
    name?: string | null;
  } | null;
  _count?: {
    orderItems?: number;
  };
}

async function fetchOrdersReport(dateRange?: { start: string; end: string }): Promise<OrderReportData[]> {
  const where: Prisma.OrderWhereInput = {};

  if (dateRange) {
    where.createdAt = {
      gte: new Date(dateRange.start),
      lte: new Date(dateRange.end)
    };
  }

  const orders = await prisma.order.findMany({
    where,
    include: {
      customer: {
        select: { name: true, email: true }
      },
      orderItems: {
        include: {
          product: {
            select: { name: true, sku: true }
          }
        }
      }
    },
    orderBy: { createdAt: 'desc' }
  });

  return orders.map((order) => {
    const rawOrder = order as unknown as LegacyOrderRecord;
    const orderItems = Array.isArray(rawOrder.orderItems)
      ? rawOrder.orderItems
      : Array.isArray(rawOrder.items)
        ? rawOrder.items
        : [];
    const customer = rawOrder.customer ?? null;

    return {
      id: rawOrder.id,
      orderNumber: rawOrder.orderNumber ?? rawOrder.id,
      totalPrice: Number(rawOrder.totalPrice ?? rawOrder.total ?? 0),
      status: rawOrder.status,
      paymentStatus: rawOrder.paymentStatus ?? 'UNKNOWN',
      createdAt: rawOrder.createdAt,
      customer: customer
        ? {
            name: customer.name ?? null,
            email: customer.email ?? null
          }
        : null,
      items: orderItems.map((item) => ({
        product: {
          name: item.product?.name ?? item.name ?? 'Unknown product',
          sku: item.product?.sku ?? item.sku ?? null
        }
      }))
    };
  });
}

async function fetchProductsReport(): Promise<ProductReportData[]> {
  const products = await prisma.product.findMany({
    include: {
      category: {
        select: { name: true }
      },
      _count: {
        select: { orderItems: true }
      }
    }
  });

  return products.map((product) => {
    const rawProduct = product as unknown as LegacyProductRecord;
    return {
      id: rawProduct.id,
      name: rawProduct.name,
      sku: rawProduct.sku ?? null,
      price: Number(rawProduct.price ?? 0),
      active: rawProduct.active ?? true,
      category: { name: rawProduct.category?.name ?? 'Uncategorized' },
      _count: { orderItems: rawProduct._count?.orderItems ?? 0 }
    };
  });
}

async function fetchRevenueReport(dateRange?: { start: string; end: string }): Promise<RevenueReportData[]> {
  const where: Prisma.OrderWhereInput = {
    status: {
      in: [OrderStatus.IN_PRODUCTION, OrderStatus.READY_FOR_DELIVERY, OrderStatus.DELIVERED]
    }
  };

  if (dateRange) {
    where.createdAt = {
      gte: new Date(dateRange.start),
      lte: new Date(dateRange.end)
    };
  }

  const orders = await prisma.order.findMany({
    where,
    select: {
      id: true,
      totalPrice: true,
      createdAt: true,
      status: true,
      customerName: true
    },
    orderBy: { createdAt: 'desc' }
  });

  return orders.map((order) => {
    const rawOrder = order as unknown as LegacyOrderRecord;
    return {
      id: rawOrder.id,
      totalPrice: Number(rawOrder.totalPrice ?? rawOrder.total ?? 0),
      createdAt: rawOrder.createdAt,
      status: rawOrder.status,
      customerName: rawOrder.customerName ?? rawOrder.customer?.name ?? null
    };
  });
}

async function fetchCustomersReport(): Promise<CustomerReportData[]> {
  const users = await prisma.user.findMany({
    where: {
      role: 'VIEWER'
    },
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      _count: {
        select: { orders: true }
      }
    }
  });

  return users.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt,
    _count: { orders: user._count.orders }
  }));
}

function convertToCSV(data: Record<string, unknown>[]): string {
  if (data.length === 0) return '';

  const headers = Object.keys(data[0]);
  const csvHeaders = headers.join(',');

  const csvRows = data.map((row) => {
    return headers
      .map((header) => {
        const value = row[header];
        if (typeof value === 'string' && (value.includes(',') || value.includes('"'))) {
          return `"${value.replace(/"/g, '""')}"`;
        }
        return String(value ?? '');
      })
      .join(',');
  });

  return [csvHeaders, ...csvRows].join('\n');
}
