// Orders Repository - Data Access Layer
// Gestiunea accesului la baza de date pentru comenzi

import { prisma } from '@/lib/prisma';
import {
  Order,
  OrderWithRelations,
  OrdersQueryParams,
  CreateOrderDTO,
  UpdateOrderDTO,
  CreateOrderItemDTO,
  UpdateOrderItemDTO,
} from '../types';
import { OrderStatus, Prisma } from '@prisma/client';
import { applyOrderStatusTransition, canTransitionOrderStatus } from '@/lib/order-status-transitions';
import { lockOrderForPricingMutation } from '@/modules/orders/application/orderPricingLock';

// ═══════════════════════════════════════════════════════════════════════════
// ORDERS CRUD
// ═══════════════════════════════════════════════════════════════════════════

export class OrdersRepository {
  /**
   * Găsește comenzi cu filtre și paginare
   */
  async findMany(params: OrdersQueryParams = {}): Promise<{
    orders: OrderWithRelations[];
    total: number;
  }> {
    const {
      page = 1,
      limit = 20,
      status,
      paymentStatus,
      search,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      customerId,
      assignedToUserId,
    } = params;

    const skip = (page - 1) * limit;

    // Build where clause
    const where: Prisma.OrderWhereInput = {};
    
    if (status) where.status = status;
    if (paymentStatus) where.paymentStatus = paymentStatus;
    if (customerId) where.customerId = customerId;
    if (assignedToUserId) where.assignedToUserId = assignedToUserId;
    
    if (search) {
      where.OR = [
        { customerName: { contains: search, mode: 'insensitive' } },
        { customerEmail: { contains: search, mode: 'insensitive' } },
        { customerPhone: { contains: search, mode: 'insensitive' } },
        { id: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          customer: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
            },
          },
          orderItems: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  sku: true,
                  price: true,
                },
              },
            },
          },
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          _count: {
            select: {
              orderItems: true,
              timeline: true,
            },
          },
        },
        orderBy: { [sortBy]: sortOrder },
        skip,
        take: limit,
      }),
      prisma.order.count({ where }),
    ]);

    return { orders, total };
  }

  /**
   * Găsește o comandă după ID cu toate relațiile
   */
  async findById(id: string): Promise<OrderWithRelations | null> {
    return prisma.order.findUnique({
      where: { id },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          },
        },
        orderItems: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                sku: true,
                price: true,
              },
            },
          },
        },
        timeline: {
          include: {
            createdBy: {
              select: {
                id: true,
                name: true,
                email: true,
                role: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
        assignedTo: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });
  }

  /**
   * Creează o comandă nouă
   */
  async create(data: CreateOrderDTO, createdByUserId: string): Promise<Order> {
    const { items, customerId, customerName, customerEmail, customerPhone, source, channel, dueDate, notes, ...rest } = data;
    const subtotal = items.reduce((sum, item) => {
      const price = Number(item.price ?? 0);
      return sum + price * item.quantity;
    }, 0);

    const safeOrderData = {
      ...rest,
      ...(customerId ? { customer: { connect: { id: customerId } } } : {}),
      ...(customerName ? { customerName } : { customerName: 'Client' }),
      ...(customerEmail ? { customerEmail } : { customerEmail: 'unknown@example.com' }),
      ...(customerPhone ? { customerPhone } : {}),
      ...(source ? { source } : {}),
      ...(channel ? { channel } : {}),
      ...(dueDate ? { dueDate: new Date(dueDate) } : {}),
      ...(notes ? { notes } : {}),
      totalPrice: new Prisma.Decimal(subtotal.toFixed(2)),
      subtotal: new Prisma.Decimal(subtotal.toFixed(2)),
      orderItems: {
        create: items.map((item) => ({
          productId: item.productId,
          ...(item.variantId ? { variantId: item.variantId } : {}),
          quantity: item.quantity,
          customDescription: item.customDescription ?? null,
          unitPrice: new Prisma.Decimal(String(item.price ?? 0)),
          lineTotal: new Prisma.Decimal(String((Number(item.price ?? 0) * item.quantity).toFixed(2))),
        })),
      },
      timeline: {
        create: {
          eventType: 'ORDER_CREATED',
          description: 'Comandă creată',
          createdById: createdByUserId,
        },
      },
    } as Prisma.OrderCreateInput;

    return prisma.order.create({
      data: safeOrderData,
      include: {
        orderItems: true,
      },
    });
  }

  /**
   * Actualizează o comandă
   */
  async update(
    id: string,
    data: UpdateOrderDTO,
    updatedByUserId: string
  ): Promise<Order> {
    const { status, paymentStatus, ...updates } = data;

    // Build timeline entry
    const timelineEntries: Prisma.OrderTimelineCreateManyInput[] = [];

    if (status) {
      timelineEntries.push({
        orderId: id,
        eventType: 'STATUS_UPDATED',
        description: `Status schimbat în ${status}`,
        createdById: updatedByUserId,
      });
    }

    if (paymentStatus) {
      timelineEntries.push({
        orderId: id,
        eventType: 'PAYMENT_STATUS_UPDATED',
        description: `Status plată schimbat în ${paymentStatus}`,
        createdById: updatedByUserId,
      });
    }

    const currentOrder = await prisma.order.findUnique({
      where: { id },
      select: { status: true, paymentStatus: true },
    });

    if (!currentOrder) {
      throw new Error('Order not found');
    }

    const nextStatus = status ?? currentOrder.status;
    const nextPaymentStatus = paymentStatus ?? currentOrder.paymentStatus;

    if (status || paymentStatus) {
      if (!canTransitionOrderStatus(currentOrder.status, nextStatus, nextPaymentStatus)) {
        throw new Error(`Invalid transition from ${currentOrder.status} to ${nextStatus}`);
      }
    }

    const order = await prisma.$transaction(async (tx) => {
      if (status || paymentStatus) {
        await applyOrderStatusTransition({
          orderId: id,
          nextStatus,
          paymentStatus: nextPaymentStatus,
          tx,
        });
      }

      return tx.order.update({
        where: { id },
        data: {
          ...(updates.assignedToUserId !== undefined ? { assignedToUserId: updates.assignedToUserId } : {}),
          ...(updates.dueDate !== undefined ? { dueDate: new Date(updates.dueDate) } : {}),
          ...(status ? { status } : {}),
          ...(paymentStatus ? { paymentStatus } : {}),
          ...(data.notes !== undefined ? { notes: data.notes } : {}),
        } as Prisma.OrderUpdateInput,
      });
    });

    // Add timeline entries
    if (timelineEntries.length > 0) {
      await prisma.orderTimeline.createMany({
        data: timelineEntries,
      });
    }

    return order;
  }

  /**
   * Șterge o comandă
   */
  async delete(id: string): Promise<void> {
    await prisma.order.delete({
      where: { id },
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // ORDER ITEMS
  // ═══════════════════════════════════════════════════════════════════════════

  async addItem(
    orderId: string,
    item: CreateOrderItemDTO,
    createdByUserId: string
  ) {
    return prisma.$transaction(async (tx) => {
      return lockOrderForPricingMutation(tx, orderId, async () => {
        const createdItem = await tx.orderItem.create({
          data: {
            orderId,
            productId: item.productId,
            variantId: item.variantId ?? null,
            quantity: item.quantity,
            customDescription: item.customDescription ?? null,
            unitPrice: new Prisma.Decimal(String(item.price ?? 0)),
            lineTotal: new Prisma.Decimal(String((Number(item.price ?? 0) * item.quantity).toFixed(2))),
          },
          include: {
            product: true,
          },
        });

        await tx.orderTimeline.create({
          data: {
            orderId,
            eventType: 'ITEM_ADDED',
            description: `Produs adăugat: ${createdItem.product.name}`,
            createdById: createdByUserId,
          },
        });

        await this.recalculateOrderTotalTx(tx, orderId);
        return createdItem;
      });
    });
  }

  async updateItem(
    orderId: string,
    itemId: string,
    updates: UpdateOrderItemDTO,
    updatedByUserId: string
  ) {
    return prisma.$transaction(async (tx) => {
      return lockOrderForPricingMutation(tx, orderId, async () => {
        const existingItem = await tx.orderItem.findUnique({
          where: { id: itemId },
          include: { product: true },
        });

        if (!existingItem) {
          throw new Error('Item not found');
        }

        const resolvedQuantity = updates.quantity ?? existingItem.quantity;
        const resolvedUnitPrice = updates.price !== undefined
          ? Number(updates.price)
          : Number(existingItem.unitPrice ?? 0);

        const updatedItem = await tx.orderItem.update({
          where: { id: itemId },
          data: {
            ...(updates.quantity !== undefined ? { quantity: updates.quantity } : {}),
            ...(updates.price !== undefined ? { unitPrice: new Prisma.Decimal(String(updates.price)) } : {}),
            ...(updates.customDescription !== undefined ? { customDescription: updates.customDescription } : {}),
            lineTotal: new Prisma.Decimal(String((resolvedQuantity * resolvedUnitPrice).toFixed(2))),
          },
          include: {
            product: true,
          },
        });

        await tx.orderTimeline.create({
          data: {
            orderId,
            eventType: 'ITEM_UPDATED',
            description: `Produs actualizat: ${updatedItem.product.name}`,
            createdById: updatedByUserId,
          },
        });

        await this.recalculateOrderTotalTx(tx, orderId);
        return updatedItem;
      });
    });
  }

  async deleteItem(orderId: string, itemId: string, deletedByUserId: string) {
    return prisma.$transaction(async (tx) => {
      await lockOrderForPricingMutation(tx, orderId, async () => {
        const item = await tx.orderItem.findUnique({
          where: { id: itemId },
          include: { product: true },
        });

        if (!item) {
          throw new Error('Item not found');
        }

        await tx.orderItem.delete({
          where: { id: itemId },
        });

        await tx.orderTimeline.create({
          data: {
            orderId,
            eventType: 'ITEM_DELETED',
            description: `Produs șters: ${item.product.name}`,
            createdById: deletedByUserId,
          },
        });

        await this.recalculateOrderTotalTx(tx, orderId);
        return null;
      });
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // HELPERS
  // ═══════════════════════════════════════════════════════════════════════════

  private async recalculateOrderTotalTx(
    tx: Prisma.TransactionClient,
    orderId: string
  ): Promise<void> {
    const rows = await tx.$queryRaw<Array<{ id: string; status: OrderStatus }>>`
      SELECT id, status
      FROM orders
      WHERE id = ${orderId}
      FOR UPDATE
    `;

    const order = rows[0];
    if (!order) {
      throw new Error('Order not found');
    }

    if (order.status !== OrderStatus.PENDING) {
      throw new Error(
        'Order pricing is locked after the order leaves PENDING status. The agreed commercial value is preserved for the current order.'
      );
    }

    const items = await tx.orderItem.findMany({
      where: { orderId },
    });

    const totalPrice = items.reduce(
      (sum, item) => sum + Number(item.lineTotal),
      0
    );

    const updated = await tx.order.update({
      where: { id: orderId, status: OrderStatus.PENDING },
      data: { totalPrice: new Prisma.Decimal(totalPrice.toFixed(2)) },
    });

    if (!updated) {
      throw new Error(
        'Order pricing is locked after the order leaves PENDING status. The agreed commercial value is preserved for the current order.'
      );
    }
  }

  private async recalculateOrderTotal(orderId: string): Promise<void> {
    await prisma.$transaction(async (tx) => {
      await this.recalculateOrderTotalTx(tx, orderId);
    });
  }
}

// Export singleton instance
export const ordersRepository = new OrdersRepository();
