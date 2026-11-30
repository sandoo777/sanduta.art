import { Prisma } from '@prisma/client';

export type InvoiceOrderLike = {
  id: string;
  createdAt: Date | string;
  customerName: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  deliveryAddress?: string | null;
  city?: string | null;
  country?: string | null;
  notes?: string | null;
  totalPrice: Prisma.Decimal | number | null;
  paymentMethod?: string | null;
  orderItems?: Array<{
    quantity: number;
    unitPrice: Prisma.Decimal | number | null;
    lineTotal?: Prisma.Decimal | number | null;
    product?: { name?: string | null } | null;
  }>;
};

export function buildInvoiceData(order: InvoiceOrderLike) {
  const total = Number(order.totalPrice ?? 0);
  const subtotal = total / 1.19;
  const tax = total - subtotal;

  return {
    invoiceNumber: `INV-${order.id.slice(0, 8).toUpperCase()}`,
    date: new Date(order.createdAt).toLocaleDateString('ro-RO'),
    dueDate: undefined,
    companyName: 'Sanduta.Art',
    companyAddress: 'Str. Exemplu, Nr. 1',
    companyCity: 'București',
    companyCountry: 'România',
    companyVAT: 'RO12345678',
    companyPhone: '+40 123 456 789',
    companyEmail: 'contact@sanduta.art',
    customerName: order.customerName,
    customerEmail: order.customerEmail || undefined,
    customerPhone: order.customerPhone || undefined,
    customerAddress: order.deliveryAddress || undefined,
    customerCity: order.city || undefined,
    customerCountry: order.country || undefined,
    items: (order.orderItems ?? []).map((item) => {
      const quantity = Number(item.quantity ?? 0);
      const unitPrice = Number(item.unitPrice ?? 0);
      const lineTotal = Number(item.lineTotal ?? unitPrice * quantity);
      return {
        name: item.product?.name ?? 'Product',
        quantity,
        price: quantity > 0 ? unitPrice : 0,
        total: lineTotal,
      };
    }),
    subtotal,
    tax,
    taxRate: 19,
    total,
    notes: order.notes || undefined,
    paymentMethod: order.paymentMethod || 'Cash on Delivery',
  };
}
