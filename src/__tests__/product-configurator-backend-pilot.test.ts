import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const getProductConfiguratorMock = vi.hoisted(() => vi.fn());

vi.mock('@/modules/products/application/getProductConfigurator', () => ({
  getProductConfigurator: getProductConfiguratorMock,
}));

vi.mock('@/modules/products/infrastructure/prismaProductConfiguratorGateway', () => ({
  prismaProductConfiguratorGateway: {},
}));

import { GET } from '@/app/api/products/[id]/configurator/route';

describe('Product Configurator backend pilot', () => {
  const originalFlag = process.env.PRODUCT_CONFIGURATOR_BACKEND_DELEGATION;
  const originalBaseUrl = process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    getProductConfiguratorMock.mockResolvedValue({
      ok: true,
      item: {
        id: 'prod-1',
        slug: 'prod-1',
        name: 'Demo product',
        description: 'Demo product description',
        type: 'CONFIGURABLE',
        active: true,
        options: [],
        materials: [],
        printMethods: [],
        finishing: [],
        pricing: {
          type: 'fixed',
          basePrice: 100,
          priceBreaks: [{ minQuantity: 1, maxQuantity: null, pricePerUnit: 100 }],
        },
        images: ['/demo.jpg'],
        defaultImage: '/demo.jpg',
        defaults: {
          finishingIds: [],
          optionValues: {},
          quantity: 1,
        },
      },
    });
  });

  afterEach(() => {
    if (originalFlag === undefined) {
      delete process.env.PRODUCT_CONFIGURATOR_BACKEND_DELEGATION;
    } else {
      process.env.PRODUCT_CONFIGURATOR_BACKEND_DELEGATION = originalFlag;
    }

    if (originalBaseUrl === undefined) {
      delete process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL;
    } else {
      process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL = originalBaseUrl;
    }

    vi.restoreAllMocks();
  });

  it('keeps the existing direct route path when the backend delegation flag is off', async () => {
    process.env.PRODUCT_CONFIGURATOR_BACKEND_DELEGATION = '0';
    process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL = 'http://127.0.0.1:4110';

    const spy = vi.spyOn(globalThis, 'fetch');

    const response = await GET(
      new NextRequest('http://localhost/api/products/prod-1/configurator'),
      { params: Promise.resolve({ id: 'prod-1' }) } as never,
    );

    expect(response.status).toBe(200);
    expect(spy).not.toHaveBeenCalled();
    expect(getProductConfiguratorMock).toHaveBeenCalledWith({ identifier: 'prod-1' }, {});
  });

  it('delegates to the NestJS backend when the feature flag is explicitly enabled', async () => {
    process.env.PRODUCT_CONFIGURATOR_BACKEND_DELEGATION = '1';
    process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL = 'http://127.0.0.1:4110';

    const payload = {
      id: 'prod-1',
      slug: 'prod-1',
      name: 'Demo product',
      pricing: {
        type: 'fixed',
        basePrice: 100,
        priceBreaks: [],
      },
      defaults: { quantity: 1 },
      options: [],
      materials: [],
      printMethods: [],
      finishing: [],
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const response = await GET(
      new NextRequest('http://localhost/api/products/prod-1/configurator'),
      { params: Promise.resolve({ id: 'prod-1' }) } as never,
    );

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://127.0.0.1:4110/dev/products/prod-1/configurator',
      expect.objectContaining({ method: 'GET' }),
    );

    const body = await response.json();
    expect(body.id).toBe('prod-1');
    expect(body.pricing.basePrice).toBe(100);
  });

  it('fails closed if the backend is unavailable while the delegation flag is enabled', async () => {
    process.env.PRODUCT_CONFIGURATOR_BACKEND_DELEGATION = '1';
    process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL = 'http://127.0.0.1:4110';

    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('backend unavailable'));

    const response = await GET(
      new NextRequest('http://localhost/api/products/prod-1/configurator'),
      { params: Promise.resolve({ id: 'prod-1' }) } as never,
    );

    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error).toMatch(/backend.*unavailable|temporarily unavailable/i);
  });
});
