import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth-helpers';
import { prisma } from '@/lib/prisma';
import {
  OfflineOrderLineInput,
  calculateLineTotal,
  validateOfflineOrderLine,
} from '@/modules/orders/offlineQuickOrder';

export async function POST(request: NextRequest) {
  const { error } = await requireRole(['OPERATOR', 'ADMIN', 'MANAGER']);
  if (error) {
    return error;
  }

  try {
    const body = await request.json();
    const items = Array.isArray(body?.items) ? (body.items as OfflineOrderLineInput[]) : [];

    if (items.length === 0) {
      return NextResponse.json({ error: 'At least one order line is required.' }, { status: 400 });
    }

    const validationErrors: string[] = [];
    items.forEach((line, index) => {
      const lineError = validateOfflineOrderLine(line, index);
      if (lineError) {
        validationErrors.push(lineError);
      }
    });

    if (validationErrors.length > 0) {
      return NextResponse.json({ error: 'Invalid order lines', details: validationErrors }, { status: 400 });
    }

    const productIds = [...new Set(items.map((line) => line.productId))];
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      include: {
        variants: {
          select: {
            id: true,
            name: true,
            price: true,
          },
        },
      },
    });

    const productMap = new Map(products.map((product) => [product.id, product]));
    const pricedItems = [] as Array<{
      productId: string;
      productName: string;
      variantId?: string;
      variantName?: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
    }>;

    for (const line of items) {
      const product = productMap.get(line.productId);
      if (!product) {
        return NextResponse.json({ error: `Product ${line.productId} not found.` }, { status: 400 });
      }

      let unitPrice = Number(product.price ?? 0);
      let variantName: string | undefined;

      if (line.variantId) {
        const variant = product.variants.find((candidate) => candidate.id === line.variantId);
        if (!variant) {
          return NextResponse.json({ error: `Variant ${line.variantId} not found.` }, { status: 400 });
        }
        unitPrice = Number(variant.price ?? 0);
        variantName = variant.name;
      }

      if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
        return NextResponse.json({
          error: `Price is unavailable for product ${product.name}.`,
        }, { status: 409 });
      }

      const lineTotal = calculateLineTotal(unitPrice, line.quantity);
      pricedItems.push({
        productId: product.id,
        productName: product.name,
        variantId: line.variantId,
        variantName,
        quantity: line.quantity,
        unitPrice,
        lineTotal,
      });
    }

    const total = pricedItems.reduce((sum, item) => sum + item.lineTotal, 0);

    return NextResponse.json({
      currency: 'MDL',
      subtotal: Number(total.toFixed(2)),
      total: Number(total.toFixed(2)),
      items: pricedItems,
    });
  } catch (err) {
    console.error('Operator order quote failed', err);
    return NextResponse.json({ error: 'Failed to calculate order quote' }, { status: 500 });
  }
}
