import { buildDelegatedIdentityHeaders } from '@/lib/backend-delegated-auth';
import {
  buildReceiptCommandIdentity,
  normalizeReceiptLines,
} from '@/modules/purchasing/application/receiptCommandIdentity';

export const PURCHASE_ORDER_RECEIVING_BACKEND_FLAG = 'PURCHASE_ORDER_RECEIVING_BACKEND_DELEGATION';
export const PURCHASE_ORDER_RECEIVING_BACKEND_BASE_URL = 'PURCHASE_ORDER_RECEIVING_BACKEND_BASE_URL';
export const PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN = 'PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN';

export type PurchaseOrderReceivingBackendLineInput = {
  materialId: string;
  quantity: number | string;
  unit?: string | null;
};

export type PurchaseOrderReceivingBackendInput = {
  purchaseOrderId: string;
  receivedQuantities: PurchaseOrderReceivingBackendLineInput[];
  actorUserId: string;
  actorEmail?: string;
  actorRole?: string;
  commandId?: string;
};

export type PurchaseOrderReceivingBackendResponse =
  | {
      ok: true;
      item: {
        id: string;
        status: string;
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

export function isPurchaseOrderReceivingBackendDelegationEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') {
    return false;
  }

  const value = (process.env.PURCHASE_ORDER_RECEIVING_BACKEND_DELEGATION ?? '0').trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

export function getPurchaseOrderReceivingBackendBaseUrl(): string {
  const configuredUrl =
    process.env.PURCHASE_ORDER_RECEIVING_BACKEND_BASE_URL ??
    process.env.PRODUCTION_LIFECYCLE_BACKEND_BASE_URL ??
    process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL ??
    process.env.NESTJS_BACKEND_BASE_URL ??
    `http://${process.env.BACKEND_HOST ?? '127.0.0.1'}:${process.env.BACKEND_PORT ?? '4100'}`;

  if (!configuredUrl || !configuredUrl.trim()) {
    throw new Error('Purchase receiving backend base URL is not configured.');
  }

  try {
    const url = new URL(configuredUrl);
    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error('Purchase receiving backend URL must use http or https.');
    }
    if (!isLocalHostname(url.hostname)) {
      throw new Error('Purchase receiving backend URL must stay on localhost for the development pilot.');
    }
    return url.origin;
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Purchase receiving backend base URL is invalid.');
    }
    throw error instanceof Error ? error : new Error('Purchase receiving backend base URL is invalid.');
  }
}

export function getPurchaseOrderReceivingBackendToken(): string {
  const token =
    process.env.PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN ??
    process.env.PRODUCTION_LIFECYCLE_BACKEND_TOKEN ??
    process.env.BACKEND_SHARED_SECRET ??
    process.env.NESTJS_BACKEND_SHARED_SECRET;

  if (!token || !token.trim()) {
    throw new Error('Purchase receiving backend token is not configured.');
  }

  return token.trim();
}

export async function receivePurchaseOrderFromBackend(
  input: PurchaseOrderReceivingBackendInput,
): Promise<PurchaseOrderReceivingBackendResponse> {
  const baseUrl = getPurchaseOrderReceivingBackendBaseUrl();
  const endpoint = new URL(`/dev/purchase-orders/${encodeURIComponent(input.purchaseOrderId)}/receive`, baseUrl).toString();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const normalizedLines = normalizeReceiptLines(input.receivedQuantities as Array<{ materialId?: string; quantity?: unknown; unit?: unknown }>);
    const commandIdentity = buildReceiptCommandIdentity({
      purchaseOrderId: input.purchaseOrderId,
      actorUserId: input.actorUserId,
      lines: normalizedLines,
      commandId: input.commandId,
    });

    const delegatedHeaders = buildDelegatedIdentityHeaders({
      userId: input.actorUserId,
      email: input.actorEmail ?? input.actorUserId,
      role: input.actorRole ?? 'ADMIN',
      scope: 'purchase-receiving',
      command: {
        commandId: commandIdentity.commandId,
        resourceId: commandIdentity.resourceId,
        method: commandIdentity.method,
        payloadHash: commandIdentity.payloadHash,
      },
    });

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...delegatedHeaders,
      },
      body: JSON.stringify({
        receivedQuantities: input.receivedQuantities,
        actorUserId: input.actorUserId,
      }),
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') ?? '';
    const rawText = await response.text();
    const payload = rawText && contentType.includes('application/json') ? JSON.parse(rawText) : rawText;

    if (!response.ok) {
      const message =
        typeof payload === 'object' && payload !== null && 'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : `Purchase receiving backend request failed with status ${response.status}.`;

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
        error: 'Purchase receiving backend returned an invalid payload.',
      };
    }

    if ('item' in payload && payload.item && typeof payload.item === 'object') {
      return {
        ok: true,
        item: payload.item as { id: string; status: string },
      };
    }

    if ('purchaseOrder' in payload && payload.purchaseOrder && typeof payload.purchaseOrder === 'object') {
      return {
        ok: true,
        item: payload.purchaseOrder as { id: string; status: string },
      };
    }

    return {
      ok: false,
      status: 502,
      error: 'Purchase receiving backend returned no item payload.',
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        error: 'Purchase receiving backend timed out.',
      };
    }

    return {
      ok: false,
      status: 503,
      error: 'Purchase receiving backend is temporarily unavailable.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
