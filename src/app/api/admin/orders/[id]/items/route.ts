import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/modules/auth/nextauth";
import { prisma } from "@/lib/prisma";
import { OrderStatus, Prisma } from "@prisma/client";
import { assertOrderPricingEditable, lockOrderForPricingMutation } from "@/modules/orders/application/orderPricingLock";

async function recalculateOrderTotalTx(tx: Prisma.TransactionClient, orderId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string; status: OrderStatus }>>`
    SELECT id, status
    FROM orders
    WHERE id = ${orderId}
    FOR UPDATE
  `;

  const order = rows[0];
  if (!order) {
    throw new Error("Order not found");
  }

  assertOrderPricingEditable(order.status);

  const items = await tx.orderItem.findMany({
    where: { orderId },
  });

  const totalPrice = items.reduce((sum, item) => sum + Number(item.lineTotal), 0);

  await tx.order.update({
    where: { id: orderId },
    data: { totalPrice: new Prisma.Decimal(totalPrice.toFixed(2)) },
  });
}

/**
 * POST /api/admin/orders/[id]/items
 * Add a new item to order
 *
 * Body:
 * {
 *   productId: string,
 *   variantId?: string,
 *   quantity: number,
 *   customDescription?: string
 * }
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const session = await getServerSession(authOptions);

    if (!session || (session.user.role !== "ADMIN" && session.user.role !== "MANAGER")) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { productId, variantId, quantity, customDescription } = body;

    // Validations
    if (!productId || !quantity || quantity <= 0) {
      return NextResponse.json(
        { error: "Product ID and valid quantity required" },
        { status: 400 }
      );
    }

    // Check if order exists
    const order = await prisma.order.findUnique({
      where: { id: id },
      select: { id: true, status: true },
    });

    if (!order) {
      return NextResponse.json(
        { error: "Order not found" },
        { status: 404 }
      );
    }

    try {
      assertOrderPricingEditable(order.status);
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Order pricing is locked" },
        { status: 409 }
      );
    }

    // Get product and verify it exists
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: {
        variants: {
          where: variantId ? { id: variantId } : undefined,
        },
      },
    });

    if (!product) {
      return NextResponse.json(
        { error: "Product not found" },
        { status: 400 }
      );
    }

    // Get unit price
    let unitPrice = Number(product.price) || 0;
    if (variantId) {
      const variant = product.variants.find((v) => v.id === variantId);
      if (!variant) {
        return NextResponse.json(
          { error: "Variant not found" },
          { status: 400 }
        );
      }
      unitPrice = Number(variant.price);
    }

    const lineTotal = unitPrice * quantity;

    const item = await prisma.$transaction(async (tx) => {
      return lockOrderForPricingMutation(tx, id, async () => {
        const createdItem = await tx.orderItem.create({
          data: {
            orderId: id,
            productId,
            variantId: variantId || undefined,
            quantity,
            customDescription: customDescription || undefined,
            unitPrice,
            lineTotal,
          },
          include: {
            product: {
              select: { id: true, name: true },
            },
          },
        });

        await recalculateOrderTotalTx(tx, id);
        return createdItem;
      });
    });

    return NextResponse.json(item, { status: 201 });
  } catch (error) {
    console.error("Error adding item:", error);
    return NextResponse.json(
      { error: "Failed to add item" },
      { status: 500 }
    );
  }
}
