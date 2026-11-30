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
 * PATCH /api/admin/orders/[id]/items/[itemId]
 * Update an order item
 *
 * Body:
 * {
 *   quantity?: number,
 *   customDescription?: string
 * }
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const { id, itemId } = await params;
  try {
    const session = await getServerSession(authOptions);

    if (!session || (session.user.role !== "ADMIN" && session.user.role !== "MANAGER")) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { quantity, customDescription } = body;

    // Validation
    if (quantity !== undefined && quantity <= 0) {
      return NextResponse.json(
        { error: "Quantity must be greater than 0" },
        { status: 400 }
      );
    }

    // Check if item exists
    const existingItem = await prisma.orderItem.findUnique({
      where: { id: itemId },
    });

    if (!existingItem) {
      return NextResponse.json(
        { error: "Item not found" },
        { status: 404 }
      );
    }

    // Verify item belongs to the order
    if (existingItem.orderId !== id) {
      return NextResponse.json(
        { error: "Item does not belong to this order" },
        { status: 400 }
      );
    }

    const order = await prisma.order.findUnique({
      where: { id },
      select: { status: true },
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

    const item = await prisma.$transaction(async (tx) => {
      return lockOrderForPricingMutation(tx, id, async () => {
        const updateData: Prisma.OrderItemUpdateInput = {};
        if (quantity !== undefined) {
          updateData.quantity = quantity;
          updateData.lineTotal = Number(existingItem.unitPrice) * quantity;
        }
        if (customDescription !== undefined) {
          updateData.customDescription = customDescription || null;
        }

        const updatedItem = await tx.orderItem.update({
          where: { id: itemId },
          data: updateData,
          include: {
            product: {
              select: { id: true, name: true },
            },
          },
        });

        await recalculateOrderTotalTx(tx, id);
        return updatedItem;
      });
    });

    return NextResponse.json(item);
  } catch (error) {
    console.error("Error updating item:", error);
    return NextResponse.json(
      { error: "Failed to update item" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/admin/orders/[id]/items/[itemId]
 * Delete an order item
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const { id, itemId } = await params;
  try {
    const session = await getServerSession(authOptions);

    if (!session || (session.user.role !== "ADMIN" && session.user.role !== "MANAGER")) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    // Check if item exists
    const item = await prisma.orderItem.findUnique({
      where: { id: itemId },
    });

    if (!item) {
      return NextResponse.json(
        { error: "Item not found" },
        { status: 404 }
      );
    }

    // Verify item belongs to the order
    if (item.orderId !== id) {
      return NextResponse.json(
        { error: "Item does not belong to this order" },
        { status: 400 }
      );
    }

    const order = await prisma.order.findUnique({
      where: { id },
      select: { status: true },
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

    await prisma.$transaction(async (tx) => {
      await lockOrderForPricingMutation(tx, id, async () => {
        await tx.orderItem.delete({
          where: { id: itemId },
        });

        await recalculateOrderTotalTx(tx, id);
        return null;
      });
    });

    return NextResponse.json({ message: "Item deleted successfully" });
  } catch (error) {
    console.error("Error deleting item:", error);
    return NextResponse.json(
      { error: "Failed to delete item" },
      { status: 500 }
    );
  }
}
