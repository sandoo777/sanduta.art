import { mapProductToConfigurator } from '../../../lib/products/mapProductToConfigurator';
import type { ConfiguratorProduct } from '../../configurator/types';

export type ProductConfiguratorRecord = Parameters<typeof mapProductToConfigurator>[0];

export type ProductConfiguratorGateway = {
  findProductForConfigurator: (identifier: string) => Promise<ProductConfiguratorRecord | null>;
};

export type GetProductConfiguratorSuccess = {
  ok: true;
  item: ConfiguratorProduct;
};

export type GetProductConfiguratorFailure = {
  ok: false;
  status: number;
  error: string;
};

export type GetProductConfiguratorResult = GetProductConfiguratorSuccess | GetProductConfiguratorFailure;

function createFailure(status: number, error: string): GetProductConfiguratorFailure {
  return { ok: false, status, error };
}

export async function getProductConfigurator(
  input: { identifier: string },
  gateway: ProductConfiguratorGateway,
): Promise<GetProductConfiguratorResult> {
  const identifier = String(input.identifier ?? '').trim();

  if (!identifier) {
    return createFailure(400, 'ID-ul produsului este obligatoriu');
  }

  const product = await gateway.findProductForConfigurator(identifier);

  if (!product || !product.active) {
    return createFailure(404, 'Produsul nu a fost găsit sau nu este activ');
  }

  if (!product.pricing) {
    return createFailure(422, 'Produsul nu are configurarea de preț necesară pentru configurator');
  }

  try {
    return {
      ok: true,
      item: mapProductToConfigurator(product),
    };
  } catch (error) {
    if (error instanceof Error && /inactive/i.test(error.message)) {
      return createFailure(404, 'Produsul nu a fost găsit sau nu este activ');
    }

    return createFailure(500, 'Nu am reușit să încărcăm datele necesare pentru configurator');
  }
}
