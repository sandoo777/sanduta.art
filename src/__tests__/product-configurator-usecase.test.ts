import { describe, expect, it } from 'vitest';
import {
  getProductConfigurator,
  type ProductConfiguratorGateway,
} from '@/modules/products/application/getProductConfigurator';

describe('getProductConfigurator', () => {
  it('returns the live configurator payload for an active product', async () => {
    const gateway: ProductConfiguratorGateway = {
      findProductForConfigurator: async () => ({
        id: 'prod-1',
        slug: 'mug',
        name: 'Mug',
        description: 'Classic ceramic mug',
        descriptionShort: 'Classic ceramic mug',
        type: 'CONFIGURABLE',
        active: true,
        price: '12.50',
        pricing: JSON.stringify({
          type: 'fixed',
          basePrice: 12.5,
          priceBreaks: [{ minQuantity: 2, maxQuantity: null, pricePerUnit: 10.5 }],
        }),
        options: JSON.stringify([
          {
            id: 'finish',
            name: 'Finish',
            type: 'dropdown',
            required: true,
            values: [{ label: 'Gloss', value: 'gloss', priceModifier: 0 }],
          },
        ]),
        metaTitle: 'Mug',
        metaDescription: 'Premium mug',
        ogImage: '/mug.jpg',
        images: [{ id: 'img-1', url: '/mug.jpg' }],
        materials: [{
          id: 'pm-1',
          material: {
            id: 'mat-1',
            name: 'Ceramic',
            unit: 'pcs',
            salePrice: '3.00',
            purchasePrice: '2.00',
            colorName: 'White',
            colorCode: '#fff',
            thumbnailUrl: '/mat.jpg',
            macroTextureUrl: '/texture.jpg',
            notes: JSON.stringify({ minWidth: 100, maxWidth: 200, unit: 'mm' }),
          },
          priceModifier: '0.50',
        }],
        printMethods: [{
          id: 'pp-1',
          printMethod: {
            id: 'print-1',
            name: 'Digital',
            type: 'digital',
            costPerM2: '1.25',
            maxWidth: 300,
            maxHeight: 200,
            materialIds: ['mat-1'],
          },
        }],
        finishing: [{
          id: 'pf-1',
          finishing: {
            id: 'fin-1',
            name: 'Lamination',
            costFix: '1.00',
            costPerUnit: '0.50',
            costPerM2: '0.25',
            compatibleMaterialIds: ['mat-1'],
            compatiblePrintMethodIds: ['print-1'],
          },
          priceModifier: '0.20',
        }],
        dimensions: JSON.stringify({ width: 100, height: 120, unit: 'mm' }),
        production: JSON.stringify({ estimatedTime: 48, leadTimeDays: 3 }),
      }),
    };

    const result = await getProductConfigurator({ identifier: 'prod-1' }, gateway);

    if (!result.ok) {
      expect.fail(`result should be ok, but received ${result.status}: ${result.error}`);
    }

    expect(result.item).toMatchObject({
      id: 'prod-1',
      slug: 'mug',
      name: 'Mug',
      active: true,
      pricing: {
        type: 'fixed',
        basePrice: 12.5,
      },
      defaults: {
        quantity: 1,
      },
    });
    expect(result.item.materials[0]).toMatchObject({
      id: 'mat-1',
      name: 'Ceramic',
      priceModifier: 0.5,
      constraints: { minWidth: 100, maxWidth: 200, unit: 'mm' },
    });
    expect(result.item.printMethods[0].id).toBe('print-1');
    expect(result.item.finishing[0].id).toBe('fin-1');
    expect(result.item.images).toContain('/mug.jpg');
  });

  it('returns a 404 when the active product cannot be found', async () => {
    const gateway: ProductConfiguratorGateway = {
      findProductForConfigurator: async () => null,
    };

    const result = await getProductConfigurator({ identifier: 'missing' }, gateway);

    expect(result.ok).toBe(false);
    if (result.ok) {
      expect.fail('result should be a failure');
    }
    expect(result.status).toBe(404);
    expect(result.error).toMatch(/nu a fost găsit|not found/i);
  });

  it('returns a 422 when pricing data is missing', async () => {
    const gateway: ProductConfiguratorGateway = {
      findProductForConfigurator: async () => ({
        id: 'prod-2',
        slug: 'plain',
        name: 'Plain',
        active: true,
        price: '5.00',
        pricing: null,
        options: '[]',
        images: [],
        materials: [],
        printMethods: [],
        finishing: [],
      }),
    };

    const result = await getProductConfigurator({ identifier: 'plain' }, gateway);

    expect(result.ok).toBe(false);
    if (result.ok) {
      expect.fail('result should be a failure');
    }
    expect(result.status).toBe(422);
    expect(result.error).toMatch(/preț|pricing/i);
  });
});
