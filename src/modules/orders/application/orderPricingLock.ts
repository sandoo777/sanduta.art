import { OrderStatus, Prisma } from '@prisma/client';

export type LockedOrderRow = {
  id: string;
  status: OrderStatus;
};

export function canEditOrderPricing(status: OrderStatus | string | null | undefined): boolean {
  return status === OrderStatus.PENDING;
}

export function assertOrderPricingEditable(status: OrderStatus | string | null | undefined): void {
  if (!canEditOrderPricing(status)) {
    throw new Error(
      'Order pricing is locked after the order leaves PENDING status. The agreed commercial value is preserved for the current order.'
    );
  }
}

export async function lockOrderForPricingMutation<T>(
  tx: Prisma.TransactionClient,
  orderId: string,
  callback: (order: LockedOrderRow) => Promise<T>
): Promise<T> {
  const rows = await tx.$queryRaw<Array<LockedOrderRow>>`
    SELECT id, status
    FROM orders
    WHERE id = ${orderId}
    FOR UPDATE
  `;

  const order = rows[0];
  if (!order) {
    throw new Error('Order not found');
  }

  assertOrderPricingEditable(order.status);
  return callback(order);
}
