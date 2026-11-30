import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';

import { applyOrderStatusTransition, canTransitionOrderStatus } from '@/lib/order-status-transitions';

export function validateOrderStatusTransition(currentStatus: OrderStatus, nextStatus: OrderStatus, paymentStatus: PaymentStatus): void {
  if (!canTransitionOrderStatus(currentStatus, nextStatus, paymentStatus)) {
    throw new Error(`Invalid transition from ${currentStatus} to ${nextStatus}`);
  }
}

export type TransitionOrderStatusInput = {
  orderId: string;
  currentStatus: OrderStatus;
  nextStatus: OrderStatus;
  paymentStatus?: PaymentStatus;
  tx: Prisma.TransactionClient | typeof import('@/lib/prisma').prisma;
};

export async function transitionOrderStatus({
  orderId,
  currentStatus,
  nextStatus,
  paymentStatus,
  tx,
}: TransitionOrderStatusInput): Promise<{ id: string; oldStatus: OrderStatus; newStatus: OrderStatus; oldPaymentStatus: PaymentStatus; newPaymentStatus: PaymentStatus }> {
  const effectivePaymentStatus = paymentStatus ?? PaymentStatus.PENDING;
  validateOrderStatusTransition(currentStatus, nextStatus, effectivePaymentStatus);

  return applyOrderStatusTransition({
    orderId,
    nextStatus,
    paymentStatus: effectivePaymentStatus,
    tx,
  });
}
