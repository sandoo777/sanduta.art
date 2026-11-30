import { describe, expect, it } from 'vitest';
import { ProductsService } from '../../backend/src/products/products.service';

describe('NestJS Product Configurator pilot', () => {
  it('reuses the extracted use case without duplicating business logic', async () => {
    const service = new ProductsService({
      async findProductForConfigurator(identifier: string) {
        expect(identifier).toBe('prod-1');

        return {
          id: 'prod-1',
          slug: 'prod-1',
          name: 'Demo product',
          description: 'Demo product description',
          descriptionShort: 'Demo',
          type: 'CONFIGURABLE',
          active: true,
          price: 100,
          pricing: JSON.stringify({
            type: 'fixed',
            basePrice: 100,
            priceBreaks: [],
          }),
          options: [
            {
              id: 'size',
              name: 'Size',
              type: 'dropdown',
              required: true,
              values: [{ id: 'size-s', label: 'S', value: 'S', priceModifier: 0 }],
              rules: [],
            },
          ],
          metaTitle: 'Demo product',
          metaDescription: 'Demo product description',
          ogImage: '/demo-og.png',
          images: [{ url: '/demo-image.png', id: 'img-1' }],
          materials: [],
          printMethods: [],
          finishing: [],
          dimensions: JSON.stringify({ width: 300, height: 200, unit: 'mm' }),
          production: JSON.stringify({ operations: [], estimatedTime: 60, leadTimeDays: 3 }),
        };
      },
    });

    const result = await service.getConfigurator('prod-1');

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error('Unexpected configurator failure');
    }

    expect(result.item.id).toBe('prod-1');
    expect(result.item.name).toBe('Demo product');
    expect(result.item.defaultImage).toBe('/demo-image.png');
    expect(result.item.defaults.quantity).toBe(1);
    expect(Array.isArray(result.item.options)).toBe(true);
  });
});
