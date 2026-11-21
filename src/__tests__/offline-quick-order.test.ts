import { describe, expect, it } from 'vitest';
import {
  buildOfflineOrderLineDescription,
  calculateLineTotal,
  normalizeOfflineChannel,
  validateOfflineQuickCreatePayload,
} from '@/modules/orders/offlineQuickOrder';

describe('offline quick order helpers', () => {
  it('normalizes supported channels', () => {
    expect(normalizeOfflineChannel('walk-in')).toBe('WALK_IN');
    expect(normalizeOfflineChannel('phone')).toBe('PHONE');
    expect(normalizeOfflineChannel('EMAIL')).toBe('EMAIL');
    expect(normalizeOfflineChannel('invalid')).toBeNull();
  });

  it('validates payload errors', () => {
    const errors = validateOfflineQuickCreatePayload({
      customerId: '',
      channel: 'WALK_IN',
      items: [{ productId: '', quantity: 0 }],
    });

    expect(errors).toContain('Customer is required.');
    expect(
      errors.some(
        (entry) => entry.includes('product is required') || entry.includes('quantity must be greater than 0')
      )
    ).toBe(true);
  });

  it('builds line total with money rounding', () => {
    expect(calculateLineTotal(12.345, 3)).toBe(37.04);
  });

  it('builds custom line description from optional fields', () => {
    const description = buildOfflineOrderLineDescription({
      productId: 'prod-1',
      quantity: 1,
      dimensions: '100x70',
      material: 'Canvas',
      notes: 'Urgent',
    });

    expect(description).toContain('Dimensiuni: 100x70');
    expect(description).toContain('Material: Canvas');
    expect(description).toContain('Obs: Urgent');
  });
});
