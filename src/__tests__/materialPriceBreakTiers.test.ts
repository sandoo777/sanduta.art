import { describe, expect, it } from 'vitest';
import { materialFormSchema, type MaterialFormData } from '@/lib/validations/admin';
import { getMaterialPrice } from '@/modules/materials/pricing';

function baseMaterial(priceBreaks: MaterialFormData['priceBreaks']): MaterialFormData {
  return {
    name: 'Test Material',
    categoryId: 'cat-1',
    consumptionType: 'AREA_BASED',
    active: true,
    unit: 'unit',
    stock: '100',
    minStock: '10',
    salePriceMode: 'amount',
    compatibleMethods: [],
    compatibleEquipment: [],
    priceBreaks,
  } as unknown as MaterialFormData;
}

function getMessages(result: ReturnType<typeof materialFormSchema.safeParse>) {
  if (result.success) {
    return [] as string[];
  }

  return result.error.issues.map((issue) => issue.message);
}

describe('materialFormSchema - priceBreak rules', () => {
  it('accepts the final open-ended tier when qtyMax is empty', () => {
    const result = materialFormSchema.safeParse(
      baseMaterial([
        { qtyMin: '2500', qtyMax: '4999', price: '90', discount: '10' },
        { qtyMin: '5000', qtyMax: '', price: '85', discount: '15' },
      ])
    );

    expect(result.success).toBe(true);
  });

  it('rejects an intermediate tier without qtyMax', () => {
    const result = materialFormSchema.safeParse(
      baseMaterial([
        { qtyMin: '2500', qtyMax: '', price: '90', discount: '10' },
        { qtyMin: '5000', qtyMax: '9999', price: '85', discount: '15' },
      ])
    );

    expect(result.success).toBe(false);
    expect(getMessages(result).some((message) => message.includes('Ultimul rând deschis'))).toBe(true);
  });

  it('rejects overlapping intervals', () => {
    const result = materialFormSchema.safeParse(
      baseMaterial([
        { qtyMin: '2500', qtyMax: '5000', price: '90', discount: '10' },
        { qtyMin: '4000', qtyMax: '7000', price: '85', discount: '15' },
      ])
    );

    expect(result.success).toBe(false);
    expect(getMessages(result).some((message) => message.includes('suprapun'))).toBe(true);
  });

  it('rejects interval gaps', () => {
    const result = materialFormSchema.safeParse(
      baseMaterial([
        { qtyMin: '2500', qtyMax: '4999', price: '90', discount: '10' },
        { qtyMin: '5500', qtyMax: '8000', price: '85', discount: '15' },
      ])
    );

    expect(result.success).toBe(false);
    expect(getMessages(result).some((message) => message.includes('gol'))).toBe(true);
  });

  it('accepts consecutive intervals', () => {
    const result = materialFormSchema.safeParse(
      baseMaterial([
        { qtyMin: '2500', qtyMax: '4999', price: '90', discount: '10' },
        { qtyMin: '5000', qtyMax: '8000', price: '85', discount: '15' },
      ])
    );

    expect(result.success).toBe(true);
  });

  it('accepts a single valid tier', () => {
    const result = materialFormSchema.safeParse(
      baseMaterial([
        { qtyMin: '2500', qtyMax: '9999', price: '90', discount: '10' },
      ])
    );

    expect(result.success).toBe(true);
  });

  it('rejects an open-ended final tier followed by another tier', () => {
    const result = materialFormSchema.safeParse(
      baseMaterial([
        { qtyMin: '2500', qtyMax: '4999', price: '90', discount: '10' },
        { qtyMin: '5000', qtyMax: '', price: '85', discount: '15' },
        { qtyMin: '6000', qtyMax: '7000', price: '80', discount: '20' },
      ])
    );

    expect(result.success).toBe(false);
    expect(getMessages(result).some((message) => message.includes('Ultimul rând deschis'))).toBe(true);
  });
});

describe('acceptance test - quantity 15000 with tiers 2500-4999=10% and 5000-NULL=15%', () => {
  const priceBreaks = [
    { qtyMin: 2500, qtyMax: 4999, price: 100, discount: 10 },
    { qtyMin: 5000, qtyMax: null, price: 100, discount: 15 },
  ];

  it('validates successfully via materialFormSchema', () => {
    const result = materialFormSchema.safeParse(
      baseMaterial([
        { qtyMin: '2500', qtyMax: '4999', price: '90', discount: '10' },
        { qtyMin: '5000', qtyMax: '', price: '85', discount: '15' },
      ])
    );

    expect(result.success).toBe(true);
  });

  it('applies the 15% open-ended tier for qty 15000 with no errors', () => {
    const matched = getMaterialPrice({ priceBreaks }, 15000);

    expect(matched).not.toBeNull();
    expect(matched?.discount).toBe(15);
    expect(matched?.finalPrice).toBe(85);
  });
});
