import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.PENDING]: [
    OrderStatus.IN_PREPRODUCTION,
    OrderStatus.IN_DESIGN,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.IN_PREPRODUCTION]: [
    OrderStatus.IN_DESIGN,
    OrderStatus.IN_PRODUCTION,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.IN_DESIGN]: [
    OrderStatus.IN_PRODUCTION,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.IN_PRODUCTION]: [
    OrderStatus.IN_PRINTING,
    OrderStatus.QUALITY_CHECK,
    OrderStatus.READY_FOR_DELIVERY,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.IN_PRINTING]: [
    OrderStatus.QUALITY_CHECK,
    OrderStatus.READY_FOR_DELIVERY,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.QUALITY_CHECK]: [
    OrderStatus.READY_FOR_DELIVERY,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.READY_FOR_DELIVERY]: [
    OrderStatus.DELIVERED,
    OrderStatus.CANCELLED,
  ],
  [OrderStatus.DELIVERED]: [OrderStatus.CANCELLED],
  [OrderStatus.CANCELLED]: [],
};

export function canTransitionOrderStatus(
  currentStatus: OrderStatus,
  nextStatus: OrderStatus,
  paymentStatus: PaymentStatus
): boolean {
  if (currentStatus === nextStatus) {
    return true;
  }

  if (currentStatus === OrderStatus.CANCELLED) {
    return false;
  }

  // This is a business rule already present in the historical tests and in the manual order flow.
  // It is not inferred as new semantics; it is kept as the current documented behavior while awaiting
  // an explicit product decision if returning a delivered order should be allowed in a different workflow.
  if (currentStatus === OrderStatus.DELIVERED && nextStatus !== OrderStatus.CANCELLED) {
    return false;
  }

  if (nextStatus === OrderStatus.IN_PRODUCTION && paymentStatus !== PaymentStatus.PAID) {
    return false;
  }

  return ORDER_TRANSITIONS[currentStatus]?.includes(nextStatus) ?? false;
}

export async function applyOrderStatusTransition({
  orderId,
  nextStatus,
  paymentStatus,
  tx,
}: {
  orderId: string;
  nextStatus: OrderStatus;
  paymentStatus?: PaymentStatus;
  tx: Prisma.TransactionClient | typeof import('@/lib/prisma').prisma;
}): Promise<{ id: string; oldStatus: OrderStatus; newStatus: OrderStatus; oldPaymentStatus: PaymentStatus; newPaymentStatus: PaymentStatus }> {
  const currentRows = await tx.$queryRaw<Array<{ id: string; status: OrderStatus; paymentStatus: PaymentStatus }>>`
    SELECT id, status, "paymentStatus" as "paymentStatus"
    FROM orders
    WHERE id = ${orderId}
    FOR UPDATE
  `;

  const current = currentRows[0];
  if (!current) {
    throw new Error('ORDER_NOT_FOUND');
  }

  const effectivePaymentStatus = paymentStatus ?? current.paymentStatus;
  if (!canTransitionOrderStatus(current.status, nextStatus, effectivePaymentStatus)) {
    throw new Error(`Invalid transition from ${current.status} to ${nextStatus}`);
  }

  const updated = await tx.order.update({
    where: { id: orderId },
    data: {
      status: nextStatus,
      paymentStatus: effectivePaymentStatus,
    },
  });

  return {
    id: updated.id,
    oldStatus: current.status,
    newStatus: nextStatus,
    oldPaymentStatus: current.paymentStatus,
    newPaymentStatus: effectivePaymentStatus,
  };
}
