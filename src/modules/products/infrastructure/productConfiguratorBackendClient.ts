import type { ConfiguratorProduct } from '@/modules/configurator/types';

export const PRODUCT_CONFIGURATOR_BACKEND_FLAG = 'PRODUCT_CONFIGURATOR_BACKEND_DELEGATION';
export const PRODUCT_CONFIGURATOR_BACKEND_BASE_URL = 'PRODUCT_CONFIGURATOR_BACKEND_BASE_URL';

export type ProductConfiguratorBackendResponse =
  | {
      ok: true;
      item: ConfiguratorProduct;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

function isLocalHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost')
  );
}

export function isProductConfiguratorBackendDelegationEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') {
    return false;
  }

  const value = (process.env.PRODUCT_CONFIGURATOR_BACKEND_DELEGATION ?? '0').trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

export function getProductConfiguratorBackendBaseUrl(): string {
  const configuredUrl =
    process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL ??
    process.env.NESTJS_BACKEND_BASE_URL ??
    `http://${process.env.BACKEND_HOST ?? '127.0.0.1'}:${process.env.BACKEND_PORT ?? '4110'}`;

  if (!configuredUrl || !configuredUrl.trim()) {
    throw new Error('Product configurator backend base URL is not configured.');
  }

  try {
    const url = new URL(configuredUrl);

    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error('Product configurator backend URL must use http or https.');
    }

    if (!isLocalHostname(url.hostname)) {
      throw new Error('Product configurator backend URL must stay on localhost for the development pilot.');
    }

    return url.origin;
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Product configurator backend base URL is invalid.');
    }

    throw error instanceof Error ? error : new Error('Product configurator backend base URL is invalid.');
  }
}

export async function fetchProductConfiguratorFromBackend(
  identifier: string,
): Promise<ProductConfiguratorBackendResponse> {
  const baseUrl = getProductConfiguratorBackendBaseUrl();
  const endpoint = new URL(`/dev/products/${encodeURIComponent(identifier)}/configurator`, baseUrl).toString();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') ?? '';
    const rawText = await response.text();
    const payload = rawText && contentType.includes('application/json') ? JSON.parse(rawText) : rawText;

    if (!response.ok) {
      const message =
        typeof payload === 'object' && payload !== null && 'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : `Product configurator backend request failed with status ${response.status}.`;

      return {
        ok: false,
        status: response.status,
        error: message,
      };
    }

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return {
        ok: false,
        status: 502,
        error: 'Product configurator backend returned an invalid payload.',
      };
    }

    return {
      ok: true,
      item: payload as ConfiguratorProduct,
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        error: 'Product configurator backend timed out.',
      };
    }

    return {
      ok: false,
      status: 503,
      error: 'Product configurator backend is temporarily unavailable.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
