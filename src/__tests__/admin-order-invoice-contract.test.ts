import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { buildInvoiceData } from '@/lib/invoice-data';

describe('admin order invoice contract', () => {
  it('builds invoice data from the real Prisma order shape', () => {
    const order = {
      id: 'ord_123',
      createdAt: new Date('2026-01-15T12:00:00.000Z'),
      customerName: 'Ana Test',
      customerEmail: 'ana@example.com',
      customerPhone: '+373 123 456',
      deliveryAddress: 'Strada Test 1',
      city: 'Chișinău',
      country: 'MD',
      notes: 'Urgent',
      totalPrice: new Prisma.Decimal('246.50'),
      orderItems: [
        {
          quantity: 2,
          unitPrice: new Prisma.Decimal('100.00'),
          lineTotal: new Prisma.Decimal('200.00'),
          product: { name: 'Poster' },
        },
      ],
    };

    const invoice = buildInvoiceData(order as Parameters<typeof buildInvoiceData>[0]);

    expect(invoice.invoiceNumber).toBe('INV-ORD_123'.slice(0, 12));
    expect(invoice.customerName).toBe('Ana Test');
    expect(invoice.items).toHaveLength(1);
    expect(invoice.items[0]).toMatchObject({
      name: 'Poster',
      quantity: 2,
      price: 100,
      total: 200,
    });
    expect(invoice.total).toBe(246.5);
    expect(invoice.tax).toBeGreaterThan(0);
    expect(invoice.paymentMethod).toBe('Cash on Delivery');
  });
});
