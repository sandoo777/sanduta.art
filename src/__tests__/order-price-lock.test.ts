import { describe, expect, it } from 'vitest';
import { OrderStatus } from '@prisma/client';

import { assertOrderPricingEditable, canEditOrderPricing } from '@/lib/order-pricing';

describe('order pricing lock', () => {
  it('allows item and total edits while the order is still pending', () => {
    expect(canEditOrderPricing(OrderStatus.PENDING)).toBe(true);
    expect(() => assertOrderPricingEditable(OrderStatus.PENDING)).not.toThrow();
  });

  it('locks the commercial price once the order leaves pending', () => {
    expect(canEditOrderPricing(OrderStatus.IN_PREPRODUCTION)).toBe(false);
    expect(() => assertOrderPricingEditable(OrderStatus.IN_PREPRODUCTION)).toThrow(
      /pricing is locked/i
    );
    expect(() => assertOrderPricingEditable(OrderStatus.DELIVERED)).toThrow(
      /pricing is locked/i
    );
  });
});
