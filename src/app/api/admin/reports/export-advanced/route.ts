import { NextRequest, NextResponse } from 'next/server';
import { OrderStatus, Prisma } from '@prisma/client';
import { requireRole } from '@/lib/auth-helpers';
import { prisma } from '@/lib/prisma';
import { logger, logApiError, createErrorResponse } from '@/lib/logger';
import ExcelJS from 'exceljs';

type ReportData = SalesReportData | OrderReportRow[] | ProductReportRow[] | InventoryReportRow[] | OperatorReportRow[];

function isSalesReportData(value: ReportData): value is SalesReportData {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && 'summary' in value && 'rows' in value;
}

function toReportRows(value: ReportData): Record<string, unknown>[] {
  if (isSalesReportData(value)) {
    return value.rows as unknown as Record<string, unknown>[];
  }

  return value as unknown as Record<string, unknown>[];
}

function toReportSummary(value: ReportData): Record<string, string | number> | undefined {
  if (!isSalesReportData(value)) {
    return undefined;
  }

  return value.summary as Record<string, string | number>;
}

export async function POST(request: NextRequest) {
  try {
    const { user, error } = await requireRole(['ADMIN', 'MANAGER']);
    if (error) return error;

    const body = await request.json();
    const { reportType, format, dateRange, filters } = body;

    if (!reportType || !format) {
      return createErrorResponse('Report type and format are required', 400);
    }

    logger.info('API:ReportsExport', 'Exporting report', {
      userId: user.id,
      reportType,
      format
    });

    let data: ReportData;
    let filename = '';

    switch (reportType) {
      case 'sales':
        data = await getSalesReport(dateRange, filters);
        filename = `sales-report-${Date.now()}`;
        break;
      case 'orders':
        data = await getOrdersReport(dateRange, filters);
        filename = `orders-report-${Date.now()}`;
        break;
      case 'products':
        data = await getProductsReport(filters);
        filename = `products-report-${Date.now()}`;
        break;
      case 'inventory':
        data = await getInventoryReport(filters);
        filename = `inventory-report-${Date.now()}`;
        break;
      case 'operators':
        data = await getOperatorsReport(dateRange);
        filename = `operators-report-${Date.now()}`;
        break;
      default:
        return createErrorResponse('Invalid report type', 400);
    }

    if (format === 'excel') {
      const buffer = await generateExcel(reportType, data);
      return new NextResponse(Uint8Array.from(buffer), {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${filename}.xlsx"`
        }
      });
    }

    if (format === 'pdf') {
      const buffer = await generateReportPDF(reportType, data);
      return new NextResponse(Uint8Array.from(buffer), {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${filename}.pdf"`
        }
      });
    }

    if (format === 'csv') {
      const csv = convertToCSV(toReportRows(data));
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv',
          'Content-Disposition': `attachment; filename="${filename}.csv"`
        }
      });
    }

    return createErrorResponse('Invalid format', 400);
  } catch (error) {
    logApiError('API:ReportsExport', error);
    return createErrorResponse('Failed to export report', 500);
  }
}

interface ReportFilters {
  status?: string;
  categoryId?: string;
  active?: boolean;
  lowStock?: boolean;
  threshold?: number;
}

interface SalesReportData {
  summary: {
    totalRevenue: number;
    totalOrders: number;
    averageOrderValue: number;
    period: string;
  };
  rows: SalesReportRow[];
}

interface SalesReportRow {
  orderNumber: string;
  customerName: string | null;
  customerEmail: string | null;
  totalPrice: number;
  status: string;
  paymentStatus: string;
  createdAt: Date;
  itemsCount: number;
}

interface OrderReportRow {
  orderNumber: string;
  customerName: string | null;
  customerEmail: string | null;
  totalPrice: number;
  status: string;
  paymentStatus: string;
  deliveryStatus: string | null;
  createdAt: Date;
  items: string;
}

interface ProductReportRow {
  name: string;
  sku: string | null;
  category: string;
  price: number;
  active: boolean;
  totalOrders: number;
  createdAt: Date;
}

interface InventoryReportRow {
  name: string;
  sku: string | null;
  stock: number;
  minStock: number;
  unit: string;
  costPerUnit: number;
  totalValue: number;
  status: 'OUT_OF_STOCK' | 'LOW_STOCK' | 'IN_STOCK';
}

interface OperatorReportRow {
  name: string | null;
  email: string | null;
  role: string;
  totalJobs: number;
  completedJobs: number;
  efficiency: number;
  assignedOrders: number;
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

async function getSalesReport(dateRange?: { start: string; end: string }, _filters?: ReportFilters): Promise<SalesReportData> {
  const where: Prisma.OrderWhereInput = {
    status: { in: [OrderStatus.IN_PRODUCTION, OrderStatus.READY_FOR_DELIVERY, OrderStatus.DELIVERED] }
  };

  if (dateRange) {
    where.createdAt = {
      gte: new Date(dateRange.start),
      lte: new Date(dateRange.end)
    };
  }

  const orders = await prisma.order.findMany({
    where,
    include: {
      orderItems: {
        include: {
          product: { select: { name: true, sku: true } }
        }
      }
    },
    orderBy: { createdAt: 'desc' }
  });

  const totalRevenue = orders.reduce((sum, order) => {
    const rawOrder = order as unknown as LegacyOrderRecord;
    return sum + Number(rawOrder.totalPrice ?? rawOrder.total ?? 0);
  }, 0);

  return {
    summary: {
      totalRevenue,
      totalOrders: orders.length,
      averageOrderValue: orders.length > 0 ? totalRevenue / orders.length : 0,
      period: dateRange ? `${dateRange.start} - ${dateRange.end}` : 'All time'
    },
    rows: orders.map((order) => {
      const rawOrder = order as unknown as LegacyOrderRecord;
      const orderItems = Array.isArray(rawOrder.orderItems)
        ? rawOrder.orderItems
        : Array.isArray(rawOrder.items)
          ? rawOrder.items
          : [];

      return {
        orderNumber: rawOrder.orderNumber || rawOrder.id,
        customerName: rawOrder.customerName ?? rawOrder.customer?.name ?? null,
        customerEmail: rawOrder.customerEmail ?? rawOrder.customer?.email ?? null,
        totalPrice: Number(rawOrder.totalPrice ?? rawOrder.total ?? 0),
        status: rawOrder.status,
        paymentStatus: rawOrder.paymentStatus ?? 'UNKNOWN',
        createdAt: rawOrder.createdAt,
        itemsCount: orderItems.length
      };
    })
  };
}

async function getOrdersReport(dateRange?: { start: string; end: string }, filters?: ReportFilters): Promise<OrderReportRow[]> {
  const where: Prisma.OrderWhereInput = {};

  if (dateRange) {
    where.createdAt = {
      gte: new Date(dateRange.start),
      lte: new Date(dateRange.end)
    };
  }

  if (filters?.status) {
    const normalizedStatus = Object.values(OrderStatus).includes(filters.status as OrderStatus)
      ? (filters.status as OrderStatus)
      : null;

    if (normalizedStatus) {
      where.status = { in: [normalizedStatus] };
    }
  }

  const orders = await prisma.order.findMany({
    where,
    include: {
      orderItems: {
        include: {
          product: { select: { name: true } }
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

    return {
      orderNumber: rawOrder.orderNumber || rawOrder.id,
      customerName: rawOrder.customerName ?? rawOrder.customer?.name ?? null,
      customerEmail: rawOrder.customerEmail ?? rawOrder.customer?.email ?? null,
      totalPrice: Number(rawOrder.totalPrice ?? rawOrder.total ?? 0),
      status: rawOrder.status,
      paymentStatus: rawOrder.paymentStatus ?? 'UNKNOWN',
      deliveryStatus: rawOrder.deliveryStatus ?? null,
      createdAt: rawOrder.createdAt,
      items: orderItems.map((item) => item.product?.name ?? item.name ?? 'Unknown product').join(', ')
    };
  });
}

async function getProductsReport(filters?: ReportFilters): Promise<ProductReportRow[]> {
  const where: { categoryId?: string; active?: boolean } = {};

  if (filters?.categoryId) {
    where.categoryId = filters.categoryId;
  }

  if (filters?.active !== undefined) {
    where.active = filters.active;
  }

  const products = await prisma.product.findMany({
    where,
    include: {
      category: { select: { name: true } },
      _count: { select: { orderItems: true } }
    },
    orderBy: { createdAt: 'desc' }
  });

  return products.map((product) => ({
    name: product.name,
    sku: product.sku,
    category: product.category.name,
    price: Number(product.price),
    active: product.active,
    totalOrders: product._count.orderItems,
    createdAt: product.createdAt
  }));
}

async function getInventoryReport(filters?: ReportFilters): Promise<InventoryReportRow[]> {
  const where: { stock?: { lte: number }; name?: { contains?: string } } = {};

  if (filters?.lowStock) {
    where.stock = { lte: filters.threshold || 10 };
  }

  const materials = await prisma.material.findMany({
    where,
    orderBy: { name: 'asc' }
  });

  return materials.map((material) => ({
    name: material.name,
    sku: material.sku,
    stock: material.stock,
    minStock: material.minStock,
    unit: material.unit,
    costPerUnit: Number(material.purchasePrice ?? 0),
    totalValue: material.stock * Number(material.purchasePrice ?? 0),
    status: material.stock === 0 ? 'OUT_OF_STOCK' : material.stock <= material.minStock ? 'LOW_STOCK' : 'IN_STOCK'
  }));
}

async function getOperatorsReport(dateRange?: { start: string; end: string }): Promise<OperatorReportRow[]> {
  const users = await prisma.user.findMany({
    where: {
      role: { in: ['OPERATOR', 'MANAGER'] }
    },
    include: {
      productionJobs: {
        where: dateRange
          ? {
              createdAt: {
                gte: new Date(dateRange.start),
                lte: new Date(dateRange.end)
              }
            }
          : undefined,
        select: {
          id: true,
          status: true,
          startedAt: true,
          completedAt: true
        }
      },
      _count: {
        select: {
          productionJobs: true,
          assignedOrders: true
        }
      }
    }
  });

  return users.map((user) => {
    const completedJobs = user.productionJobs.filter((job) => job.status === 'COMPLETED').length;
    const totalJobs = user.productionJobs.length;
    const efficiency = totalJobs > 0 ? (completedJobs / totalJobs) * 100 : 0;

    return {
      name: user.name,
      email: user.email,
      role: user.role,
      totalJobs,
      completedJobs,
      efficiency: Math.round(efficiency),
      assignedOrders: user._count.assignedOrders
    };
  });
}

async function generateExcel(reportType: string, data: ReportData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet(reportType.charAt(0).toUpperCase() + reportType.slice(1));

  const rows = toReportRows(data);
  const summary = toReportSummary(data);
  let columns: ExcelJS.Column[] = [];

  if (reportType === 'sales' && isSalesReportData(data)) {
    columns = [
      { header: 'Order Number', key: 'orderNumber', width: 20 },
      { header: 'Customer', key: 'customerName', width: 25 },
      { header: 'Email', key: 'customerEmail', width: 30 },
      { header: 'Total', key: 'totalPrice', width: 15 },
      { header: 'Status', key: 'status', width: 20 },
      { header: 'Payment', key: 'paymentStatus', width: 15 },
      { header: 'Date', key: 'createdAt', width: 20 }
    ] as ExcelJS.Column[];
  } else if (rows.length > 0) {
    columns = Object.keys(rows[0]).map((key) => ({
      header: key.charAt(0).toUpperCase() + key.slice(1).replace(/([A-Z])/g, ' $1'),
      key,
      width: 20
    })) as ExcelJS.Column[];
  }

  worksheet.columns = columns;

  rows.forEach((row) => {
    worksheet.addRow(row);
  });

  worksheet.getRow(1).font = { bold: true };
  worksheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF6366F1' }
  };

  if (summary) {
    worksheet.addRow([]);
    worksheet.addRow(['Summary']);
    Object.entries(summary).forEach(([key, value]) => {
      worksheet.addRow([key, value]);
    });
  }

  const workbookBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(workbookBuffer);
}

async function generateReportPDF(reportType: string, data: ReportData): Promise<Buffer> {
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({ margin: 50 });
  const buffers: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => buffers.push(chunk));

  doc.fontSize(20).text(reportType.toUpperCase() + ' REPORT', { align: 'center' });
  doc.moveDown();
  doc.fontSize(10).text(`Generated: ${new Date().toLocaleDateString()}`);
  doc.moveDown();

  const summary = toReportSummary(data);
  if (summary) {
    doc.fontSize(14).text('Summary', { underline: true });
    doc.moveDown(0.5);
    Object.entries(summary).forEach(([key, value]) => {
      doc.fontSize(10).text(`${key}: ${value}`);
    });
    doc.moveDown();
  }

  const rows = toReportRows(data);
  if (rows.length > 0) {
    doc.fontSize(12).text('Details', { underline: true });
    doc.moveDown(0.5);

    rows.slice(0, 50).forEach((row, index) => {
      const rowText = JSON.stringify(row).substring(0, 100);
      doc.fontSize(8).text(`${index + 1}. ${rowText}...`);
    });
  }

  doc.end();

  return new Promise((resolve) => {
    doc.on('end', () => resolve(Buffer.concat(buffers)));
  });
}

function convertToCSV<T extends Record<string, unknown>>(data: T[]): string {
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
