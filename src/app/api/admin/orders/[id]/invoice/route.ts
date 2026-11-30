import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth-helpers';
import { resolveRouteParamValue } from '@/lib/auth-middleware';
import { generateInvoicePDF } from '@/lib/pdf/invoice-generator';
import { buildInvoiceData } from '@/lib/invoice-data';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user: _user, error } = await requireRole(['ADMIN', 'MANAGER']);
  if (error) return error;

  try {
    const orderId = await resolveRouteParamValue(params, 'id');

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        customer: true,
        orderItems: {
          include: {
            product: {
              select: { name: true },
            },
          },
        },
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const invoiceData = buildInvoiceData({
      id: order.id,
      createdAt: order.createdAt,
      customerName: order.customerName,
      customerEmail: order.customerEmail,
      customerPhone: order.customerPhone,
      deliveryAddress: order.deliveryAddress,
      city: order.city,
      country: order.country,
      notes: order.internalNotes,
      totalPrice: order.totalPrice,
      paymentMethod: order.paymentMethod ?? 'Cash on Delivery',
      orderItems: (order.orderItems ?? []).map((item) => ({
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.lineTotal,
        product: item.product ? { name: item.product.name } : null,
      })),
    });

    const pdfBuffer = await generateInvoicePDF(invoiceData);

    return new Response(new Uint8Array(pdfBuffer), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="factura-${invoiceData.invoiceNumber}.pdf"`,
        'Cache-Control': 'no-cache',
      },
    });
  } catch (err) {
    console.error('Error generating invoice:', err);
    return NextResponse.json({ error: 'Failed to generate invoice' }, { status: 500 });
  }
}
