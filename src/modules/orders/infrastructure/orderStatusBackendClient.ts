import { buildDelegatedIdentityHeaders } from '@/lib/backend-delegated-auth';

export const ORDERS_LIFECYCLE_BACKEND_FLAG = 'ORDERS_LIFECYCLE_BACKEND_DELEGATION';
export const ORDERS_LIFECYCLE_BACKEND_BASE_URL = 'ORDERS_LIFECYCLE_BACKEND_BASE_URL';
export const ORDERS_LIFECYCLE_BACKEND_TOKEN = 'ORDERS_LIFECYCLE_BACKEND_TOKEN';

export type OrderStatusBackendInput = {
  orderId: string;
  status: string;
  actorUserId: string;
  actorEmail?: string;
  actorRole?: string;
};

export type OrderStatusBackendResponse =
  | {
      ok: true;
      order: {
        id: string;
        status: string;
        updatedAt: string;
      };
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

export function isOrdersLifecycleBackendDelegationEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') {
    return false;
  }

  const value = (process.env.ORDERS_LIFECYCLE_BACKEND_DELEGATION ?? '0').trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

export function getOrdersLifecycleBackendBaseUrl(): string {
  const configuredUrl =
    process.env.ORDERS_LIFECYCLE_BACKEND_BASE_URL ??
    process.env.MATERIALS_CONSUMPTION_BACKEND_BASE_URL ??
    process.env.PRODUCTION_LIFECYCLE_BACKEND_BASE_URL ??
    process.env.PURCHASE_ORDER_RECEIVING_BACKEND_BASE_URL ??
    process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL ??
    process.env.NESTJS_BACKEND_BASE_URL ??
    `http://${process.env.BACKEND_HOST ?? '127.0.0.1'}:${process.env.BACKEND_PORT ?? '4100'}`;

  if (!configuredUrl || !configuredUrl.trim()) {
    throw new Error('Orders lifecycle backend base URL is not configured.');
  }

  try {
    const url = new URL(configuredUrl);

    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error('Orders lifecycle backend URL must use http or https.');
    }

    if (!isLocalHostname(url.hostname)) {
      throw new Error('Orders lifecycle backend URL must stay on localhost for the development pilot.');
    }

    return url.origin;
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Orders lifecycle backend base URL is invalid.');
    }

    throw error instanceof Error ? error : new Error('Orders lifecycle backend base URL is invalid.');
  }
}

export function getOrdersLifecycleBackendToken(): string {
  const token =
    process.env.ORDERS_LIFECYCLE_BACKEND_TOKEN ??
    process.env.MATERIALS_CONSUMPTION_BACKEND_TOKEN ??
    process.env.PRODUCTION_LIFECYCLE_BACKEND_TOKEN ??
    process.env.PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN ??
    process.env.BACKEND_SHARED_SECRET ??
    process.env.NESTJS_BACKEND_SHARED_SECRET;

  if (!token || !token.trim()) {
    throw new Error('Orders lifecycle backend token is not configured.');
  }

  return token.trim();
}

export async function transitionOrderStatusFromBackend(
  input: OrderStatusBackendInput,
): Promise<OrderStatusBackendResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const baseUrl = getOrdersLifecycleBackendBaseUrl();
    void getOrdersLifecycleBackendToken();
    const endpoint = new URL(`/dev/orders/${encodeURIComponent(input.orderId)}/status`, baseUrl).toString();

    const delegatedHeaders = buildDelegatedIdentityHeaders({
      userId: input.actorUserId,
      email: input.actorEmail ?? input.actorUserId,
      role: input.actorRole ?? 'ADMIN',
      scope: 'orders-lifecycle',
    });

    const response = await fetch(endpoint, {
      method: 'PATCH',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...delegatedHeaders,
      },
      body: JSON.stringify({ status: input.status }),
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') ?? '';
    const rawText = await response.text();
    const payload = rawText && contentType.includes('application/json') ? JSON.parse(rawText) : rawText;

    if (!response.ok) {
      const message =
        typeof payload === 'object' && payload !== null && 'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : `Orders lifecycle backend request failed with status ${response.status}.`;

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
        error: 'Orders lifecycle backend returned an invalid payload.',
      };
    }

    if (!('id' in payload) || !('status' in payload) || !('updatedAt' in payload)) {
      return {
        ok: false,
        status: 502,
        error: 'Orders lifecycle backend returned an incomplete status payload.',
      };
    }

    return {
      ok: true,
      order: payload as { id: string; status: string; updatedAt: string },
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        error: 'Orders lifecycle backend timed out.',
      };
    }

    return {
      ok: false,
      status: 503,
      error: 'Orders lifecycle backend is temporarily unavailable.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
