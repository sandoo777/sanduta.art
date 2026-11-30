import React from 'react';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { mapProductToConfigurator } from '@/lib/products/mapProductToConfigurator';
import { filterMaterialsByProduct } from '@/lib/configurator/filterMaterialsByProduct';
import { filterPrintMethodsByProduct } from '@/lib/configurator/filterPrintMethodsByProduct';
import { calculateProductPrice } from '@/lib/pricing/calculateProductPrice';
import { applyOptionRules } from '@/lib/configurator/applyOptionRules';
import { ConfiguratorPreview } from '@/components/configurator/ConfiguratorPreview';
import type { ConfiguratorProduct, ConfiguratorSelections } from '@/modules/configurator/types';

vi.mock('next/image', () => ({
  __esModule: true,
  default: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} data-testid="next-image" />
  ),
}));

const basePrismaProduct = {
  id: 'prod-standard',
  name: 'Poster Standard',
  slug: 'poster-standard',
  sku: null,
  description: 'Poster de test',
  descriptionShort: 'Poster premium',
  type: 'STANDARD',
  price: new Prisma.Decimal('120'),
  categoryId: 'cat-1',
  active: true,
  metaTitle: null,
  metaDescription: null,
  ogImage: null,
  options: [
    {
      id: 'color',
      name: 'Culoare',
      type: 'dropdown',
      required: true,
      values: [
        { label: 'Alb', value: 'alb', priceModifier: 0 },
        { label: 'Negru', value: 'negru', priceModifier: 10 },
      ],
      rules: [
        {
          condition: 'option.color = negru',
          action: 'price:15',
        },
      ],
    },
  ],
  pricing: {
    type: 'per_unit',
    basePrice: 120,
    priceBreaks: [{ minQuantity: 100, maxQuantity: null, pricePerUnit: 90 }],
  },
  production: {
    operations: [{ name: 'Print', order: 1, timeMinutes: 20 }],
    estimatedTime: 20,
  },
  dimensions: {
    widthMin: 10,
    widthMax: 200,
    heightMin: 10,
    heightMax: 300,
    unit: 'cm',
  },
  createdAt: new Date(),
  updatedAt: new Date(),
  images: [
    {
      id: 'img-1',
      url: 'https://example.com/poster.png',
      productId: 'prod-standard',
      createdAt: new Date(),
    },
  ],
  materials: [
    {
      id: 'rel-mat',
      productId: 'prod-standard',
      materialId: 'mat-1',
      priceModifier: new Prisma.Decimal('5'),
      createdAt: new Date(),
      material: {
        id: 'mat-1',
        name: 'PVC premium',
        categoryId: 'cat-material',
        consumptionType: 'AREA_BASED',
        sku: 'PVC-01',
        unit: 'm2',
        stock: 100,
        minStock: 5,
        notes: JSON.stringify({ maxWidth: 250, unit: 'cm' }),
        active: true,
        isTemplate: false,
        purchasePrice: new Prisma.Decimal('30'),
        salePrice: new Prisma.Decimal('35'),
        salePriceMode: 'amount',
        wastePercent: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
        properties: null,
        materialType: null,
        primarySupplierId: null,
        formatId: null,
        thickness: null,
        density: null,
        salePricePercent: null,
        finishType: null,
        packagingLabel: null,
        packagingQty: null,
        packagingPrice: null,
        consumptionRate: null,
        colorName: null,
        colorCode: null,
        thumbnailUrl: null,
        macroTextureUrl: null,
      },
    },
  ],
  printMethods: [
    {
      id: 'rel-pm',
      productId: 'prod-standard',
      printMethodId: 'pm-1',
      createdAt: new Date(),
      printMethod: {
        id: 'pm-1',
        name: 'Digital UV',
        type: 'Digital',
        baseCost: new Prisma.Decimal('18'),
        costPerM2: new Prisma.Decimal('18'),
        costPerSheet: null,
        speed: null,
        maxWidth: 2500,
        maxHeight: 1500,
        description: null,
        active: true,
        materialIds: ['mat-1'],
        createdAt: new Date(),
        updatedAt: new Date(),
        isOutsourced: false,
        costFurnizorPerM2: null,
        costFurnizorPerUnit: null,
        termenFurnizor: null,
        markup: null,
        colorMode: null,
        compatibleMaterials: [],
        compatibleEquipment: [],
        consumables: [],
        productionJobs: [],
        productPrintMethods: [],
        defaultProducts: [],
      },
    },
  ],
  finishing: [
    {
      id: 'rel-fin',
      productId: 'prod-standard',
      finishingId: 'fin-1',
      priceModifier: new Prisma.Decimal('3'),
      createdAt: new Date(),
      finishing: {
        id: 'fin-1',
        name: 'Laminare lucioasa',
        type: 'Laminare',
        costFix: new Prisma.Decimal('15'),
        costPerUnit: new Prisma.Decimal('1'),
        costPerM2: new Prisma.Decimal('5'),
        timeSeconds: 60,
        compatibleMaterialIds: ['mat-1'],
        compatiblePrintMethodIds: ['pm-1'],
        description: null,
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        productFinishing: [],
      },
    },
  ],
} as unknown as Prisma.ProductGetPayload<{
  include: {
    images: true;
    materials: {
      include: {
        material: true;
      };
    };
    printMethods: {
      include: {
        printMethod: true;
      };
    };
    finishing: {
      include: {
        finishing: true;
      };
    };
  };
}>;

function buildConfiguratorProduct(overrides: Partial<ConfiguratorProduct> = {}): ConfiguratorProduct {
  const mapped = mapProductToConfigurator(basePrismaProduct);
  return {
    ...mapped,
    ...overrides,
  };
}

describe('Configurator sync pipeline', () => {
  let product: ConfiguratorProduct;
  let selections: ConfiguratorSelections;

  beforeEach(() => {
    product = buildConfiguratorProduct();
    selections = {
      quantity: 10,
      materialId: product.materials[0]?.id,
      printMethodId: product.printMethods[0]?.id,
      finishingIds: product.finishing.slice(0, 1).map((item) => item.id),
      options: { color: 'alb' },
      dimension: { width: 50, height: 70, unit: 'cm' },
    } as ConfiguratorSelections;
  });

  it('Produs standard -> mapare completa pentru configurator', () => {
    const mapped = mapProductToConfigurator(basePrismaProduct);
    expect(mapped.name).toBe('Poster Standard');
    expect(mapped.options).toHaveLength(1);
    expect(mapped.materials[0]?.name).toBe('PVC premium');
    expect(mapped.defaults.optionValues).toHaveProperty('color');
  });

  it('Produs configurabil -> dimensiunile limiteaza materialele disponibile', () => {
    const constrainedSelections = {
      ...selections,
      dimension: { width: 400, height: 300, unit: 'cm' as const },
    } as ConfiguratorSelections;
    const result = filterMaterialsByProduct(product, constrainedSelections);
    expect(result.materials).toHaveLength(0);
    expect(result.issues[0]).toMatch(/nu este compatibil/);
  });

  it('Price breaks -> totalul scade corespunzator cantitatii', () => {
    const highQuantity = { ...selections, quantity: 150 } as ConfiguratorSelections;
    const summary = calculateProductPrice(product, highQuantity);
    expect(summary.appliedPriceBreak?.minQuantity).toBe(100);
    expect(summary.base).toBeLessThan(120 * 150);
  });

  it('Formula custom -> calculeaza corect in functie de variabile', () => {
    const formulaProduct = buildConfiguratorProduct({
      pricing: {
        ...product.pricing,
        type: 'formula',
        formula: 'BASE * QTY + MATERIAL_COST + PRINT_COST + OPTION_COST',
      },
    });
    const summary = calculateProductPrice(formulaProduct, selections);
    const expectedBase =
      formulaProduct.pricing.basePrice * selections.quantity +
      summary.materialCost +
      summary.printCost +
      summary.optionCost;
    expect(summary.base).toBeCloseTo(expectedBase, 2);
  });

  it('Finisaje -> adauga cost suplimentar in total', () => {
    const withoutFinishing = calculateProductPrice(product, {
      ...selections,
      finishingIds: [],
    } as ConfiguratorSelections);
    const withFinishing = calculateProductPrice(product, selections, {
      finishing: product.finishing,
    });
    expect(withFinishing.finishingCost).toBeGreaterThan(withoutFinishing.finishingCost);
  });

  it('Metode tiparire -> filtreaza dupa material si dimensiuni', () => {
    const filtered = filterPrintMethodsByProduct(product, {
      ...selections,
      materialId: 'alt-material',
      dimension: { ...selections.dimension, width: 400, height: 300, unit: 'cm' },
    } as ConfiguratorSelections);
    expect(filtered.printMethods).toHaveLength(0);
  });

  it('Optiuni custom -> regulile aplica ascundere si pret suplimentar', () => {
    const rules = applyOptionRules(product, { ...selections, options: { color: 'negru' } });
    expect(rules.priceAdjustment).toBeGreaterThan(0);
    expect(rules.visibleOptions[0]?.values.find((value) => value.value === 'negru')).toBeDefined();
  });

  it('Preview -> afiseaza selectiile si pretul final', () => {
    const summary = calculateProductPrice(product, selections);
    render(
      <ConfiguratorPreview
        product={product}
        selections={selections}
        priceSummary={summary}
        onAddToCart={() => {}}
      />
    );

    expect(screen.getAllByText('Poster Standard').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Total/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Adaug|Add to cart/i })).toBeEnabled();
  });
});
