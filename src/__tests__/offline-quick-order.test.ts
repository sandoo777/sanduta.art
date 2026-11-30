import { describe, expect, it } from 'vitest';
import {
  buildOfflineOrderPayloadSignature,
  buildOfflineOrderLineDescription,
  calculateLineTotal,
  normalizeOfflineIdempotencyKey,
  normalizeOfflineChannel,
  parseOfflineIdempotencyMarker,
  buildOfflineIdempotencyMarker,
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

  it('normalizes idempotency key and rejects invalid format', () => {
    expect(normalizeOfflineIdempotencyKey('  offline-key_1  ')).toBe('offline-key_1');
    expect(normalizeOfflineIdempotencyKey('')).toBeNull();
    expect(() => normalizeOfflineIdempotencyKey('invalid key with spaces')).toThrow(/invalid characters/i);
  });

  it('creates deterministic payload signatures', () => {
    const left = buildOfflineOrderPayloadSignature({
      customerId: 'cust-1',
      channel: 'WALK_IN',
      dueDate: '2026-11-21',
      productionNotes: 'urgent',
      items: [{ productId: 'prod-1', quantity: 2, notes: 'x' }],
    });

    const right = buildOfflineOrderPayloadSignature({
      customerId: 'cust-1',
      channel: 'WALK_IN',
      dueDate: '2026-11-21',
      productionNotes: 'urgent',
      items: [{ productId: 'prod-1', quantity: 2, notes: 'x' }],
    });

    expect(left).toBe(right);
  });

  it('serializes and parses idempotency marker', () => {
    const marker = buildOfflineIdempotencyMarker('k1', 'sig1');
    expect(parseOfflineIdempotencyMarker(marker)).toEqual({ key: 'k1', payloadSignature: 'sig1' });
    expect(parseOfflineIdempotencyMarker('no marker')).toBeNull();
  });
});
