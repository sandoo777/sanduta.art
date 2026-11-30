import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const getProductConfiguratorMock = vi.hoisted(() => vi.fn());

vi.mock('@/modules/products/application/getProductConfigurator', () => ({
  getProductConfigurator: getProductConfiguratorMock,
}));

vi.mock('@/modules/products/infrastructure/prismaProductConfiguratorGateway', () => ({
  prismaProductConfiguratorGateway: {},
}));

import { GET } from '@/app/api/products/[id]/configurator/route';

const openApiPath = path.join(process.cwd(), 'sanduta_art_architecture_rules', 'contracts', 'openapi.json');

function resolveRef<T>(doc: Record<string, unknown>, ref: string): T {
  const key = ref.replace('#/', '').split('/').reduce<Record<string, unknown> | undefined>((acc, part) => {
    if (!acc || typeof acc !== 'object') return undefined;
    return acc[part] as Record<string, unknown> | undefined;
  }, doc as Record<string, unknown>);

  if (!key) {
    throw new Error(`Unable to resolve ref: ${ref}`);
  }

  return key as T;
}

describe('product configurator OpenAPI contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('documents the live product configurator route and keeps runtime behavior aligned with the canonical contract', async () => {
    const raw = readFileSync(openApiPath, 'utf8');
    const doc = JSON.parse(raw) as Record<string, unknown>;

    expect(doc.openapi).toMatch(/^3\./);
    const route = (doc.paths as Record<string, unknown>)['/api/products/{id}/configurator'] as Record<string, unknown>;
    expect(route).toBeDefined();

    const get = route.get as Record<string, unknown>;
    expect(get.operationId).toBe('getProductConfigurator');
    expect(get.tags).toEqual(['Catalog']);
    expect((get.parameters as Array<Record<string, unknown>>)[0].name).toBe('id');
    expect((get.parameters as Array<Record<string, unknown>>)[0].required).toBe(true);

    const responses = get.responses as Record<string, unknown>;
    const response200 = responses['200'] as Record<string, unknown>;
    const responseContent = response200.content as Record<string, unknown>;
    const responseJson = responseContent['application/json'] as Record<string, unknown>;
    const responseSchema = responseJson.schema as Record<string, unknown>;
    const successSchema = resolveRef<Record<string, unknown>>(doc, responseSchema.$ref as string);
    expect((successSchema.properties as Record<string, unknown>).id).toBeDefined();
    expect((successSchema.properties as Record<string, unknown>).materials).toBeDefined();
    expect((successSchema.properties as Record<string, unknown>).pricing).toBeDefined();

    getProductConfiguratorMock.mockResolvedValue({
      ok: true,
      item: {
        id: 'prod-1',
        slug: 'mug',
        name: 'Mug',
        description: 'Classic ceramic mug',
        descriptionShort: 'Classic ceramic mug',
        type: 'CONFIGURABLE',
        active: true,
        options: [],
        materials: [
          {
            id: 'mat-1',
            name: 'Ceramic',
            unit: 'pcs',
            costPerUnit: 3,
            priceModifier: 0.5,
            constraints: { minWidth: 100, maxWidth: 200, unit: 'mm' },
          },
        ],
        printMethods: [
          { id: 'print-1', name: 'Digital', type: 'digital', costPerM2: 1.25, materialIds: ['mat-1'] },
        ],
        finishing: [
          { id: 'finish-1', name: 'Lamination', costFix: 1, priceModifier: 0.2, compatibleMaterialIds: ['mat-1'], compatiblePrintMethodIds: ['print-1'] },
        ],
        pricing: {
          type: 'fixed',
          basePrice: 12.5,
          priceBreaks: [{ minQuantity: 1, maxQuantity: null, pricePerUnit: 12.5 }],
        },
        production: { estimatedTime: 48, leadTimeDays: 3 },
        dimensions: { widthMin: 100, heightMin: 120, unit: 'mm' },
        seo: { metaTitle: 'Mug', metaDescription: 'Premium mug', ogImage: '/mug.jpg' },
        images: ['/mug.jpg'],
        defaultImage: '/mug.jpg',
        defaults: {
          materialId: 'mat-1',
          printMethodId: 'print-1',
          finishingIds: ['finish-1'],
          optionValues: {},
          quantity: 1,
        },
      },
    });

    const response = await GET(
      new NextRequest('http://localhost/api/products/prod-1/configurator'),
      { params: Promise.resolve({ id: 'prod-1' }) } as never,
    );

    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, unknown>;
    expect(body.id).toBe('prod-1');
    expect(body.slug).toBe('mug');
    expect((body.pricing as { basePrice?: number }).basePrice).toBe(12.5);
    const materials = body.materials as Array<{ constraints?: { minWidth?: number } }>;
    expect(materials[0]?.constraints?.minWidth).toBe(100);
  });

  it('documents the public not-found and pricing validation failures for the product configurator contract', async () => {
    const raw = readFileSync(openApiPath, 'utf8');
    const doc = JSON.parse(raw) as Record<string, unknown>;

    const route = (doc.paths as Record<string, unknown>)['/api/products/{id}/configurator'] as Record<string, unknown>;
    const get = route.get as Record<string, unknown>;

    expect((get.responses as Record<string, unknown>)['404']).toBeDefined();
    expect((get.responses as Record<string, unknown>)['422']).toBeDefined();

    getProductConfiguratorMock.mockResolvedValue({
      ok: false,
      status: 404,
      error: 'Produsul nu a fost găsit sau nu este activ',
    });

    const notFoundResponse = await GET(
      new NextRequest('http://localhost/api/products/missing/configurator'),
      { params: Promise.resolve({ id: 'missing' }) } as never,
    );
    expect(notFoundResponse.status).toBe(404);
    const notFoundBody = await notFoundResponse.json() as { error?: string };
    expect(notFoundBody.error).toMatch(/nu a fost găsit|not found/i);

    getProductConfiguratorMock.mockResolvedValue({
      ok: false,
      status: 422,
      error: 'Produsul nu are configurarea de preț necesară pentru configurator',
    });

    const pricingResponse = await GET(
      new NextRequest('http://localhost/api/products/no-pricing/configurator'),
      { params: Promise.resolve({ id: 'no-pricing' }) } as never,
    );
    expect(pricingResponse.status).toBe(422);
    const pricingBody = await pricingResponse.json() as { error?: string };
    expect(pricingBody.error).toMatch(/preț|pricing/i);
  });
});
