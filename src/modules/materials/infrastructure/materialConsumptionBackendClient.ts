import { buildDelegatedIdentityHeaders } from '@/lib/backend-delegated-auth';

export const MATERIALS_CONSUMPTION_BACKEND_FLAG = 'MATERIALS_CONSUMPTION_BACKEND_DELEGATION';
export const MATERIALS_CONSUMPTION_BACKEND_BASE_URL = 'MATERIALS_CONSUMPTION_BACKEND_BASE_URL';
export const MATERIALS_CONSUMPTION_BACKEND_TOKEN = 'MATERIALS_CONSUMPTION_BACKEND_TOKEN';

export type MaterialConsumptionBackendInput = {
  jobId: string;
  materialId: string;
  formatId?: string | null;
  width_mm?: number | string | null;
  height_mm?: number | string | null;
  length_mm?: number | string | null;
  quantity?: number | string | null;
  unit?: string | null;
  actorUserId: string;
  actorEmail?: string;
  actorRole?: string;
};

export type MaterialConsumptionBackendResponse =
  | {
      ok: true;
      usage: {
        id: string;
        consumed: number;
        unit: string;
        cost: number;
        remainingInventory: number;
      };
    }
  | {
      ok: false;
      status: number;
      error: string;
      payload?: unknown;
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

export function isMaterialsConsumptionBackendDelegationEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') {
    return false;
  }

  const value = (process.env.MATERIALS_CONSUMPTION_BACKEND_DELEGATION ?? '0').trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

export function getMaterialsConsumptionBackendBaseUrl(): string {
  const configuredUrl =
    process.env.MATERIALS_CONSUMPTION_BACKEND_BASE_URL ??
    process.env.PRODUCTION_LIFECYCLE_BACKEND_BASE_URL ??
    process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL ??
    process.env.NESTJS_BACKEND_BASE_URL ??
    `http://${process.env.BACKEND_HOST ?? '127.0.0.1'}:${process.env.BACKEND_PORT ?? '4100'}`;

  if (!configuredUrl || !configuredUrl.trim()) {
    throw new Error('Materials consumption backend base URL is not configured.');
  }

  try {
    const url = new URL(configuredUrl);

    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error('Materials consumption backend URL must use http or https.');
    }

    if (!isLocalHostname(url.hostname)) {
      throw new Error('Materials consumption backend URL must stay on localhost for the development pilot.');
    }

    return url.origin;
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Materials consumption backend base URL is invalid.');
    }

    throw error instanceof Error ? error : new Error('Materials consumption backend base URL is invalid.');
  }
}

export function getMaterialsConsumptionBackendToken(): string {
  const token =
    process.env.MATERIALS_CONSUMPTION_BACKEND_TOKEN ??
    process.env.PRODUCTION_LIFECYCLE_BACKEND_TOKEN ??
    process.env.BACKEND_SHARED_SECRET ??
    process.env.NESTJS_BACKEND_SHARED_SECRET;

  if (!token || !token.trim()) {
    throw new Error('Materials consumption backend token is not configured.');
  }

  return token.trim();
}

export async function consumeMaterialFromBackend(
  input: MaterialConsumptionBackendInput,
): Promise<MaterialConsumptionBackendResponse> {
  const baseUrl = getMaterialsConsumptionBackendBaseUrl();
  const endpoint = new URL(`/dev/production-jobs/${encodeURIComponent(input.jobId)}/consume-material`, baseUrl).toString();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const delegatedHeaders = buildDelegatedIdentityHeaders({
      userId: input.actorUserId,
      email: input.actorEmail ?? input.actorUserId,
      role: input.actorRole ?? 'ADMIN',
      scope: 'materials-consumption',
    });

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...delegatedHeaders,
      },
      body: JSON.stringify({
        materialId: input.materialId,
        formatId: input.formatId ?? null,
        width_mm: input.width_mm ?? null,
        height_mm: input.height_mm ?? null,
        length_mm: input.length_mm ?? null,
        quantity: input.quantity ?? null,
        unit: input.unit ?? null,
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
          : `Materials consumption backend request failed with status ${response.status}.`;

      return {
        ok: false,
        status: response.status,
        error: message,
        payload,
      };
    }

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return {
        ok: false,
        status: 502,
        error: 'Materials consumption backend returned an invalid payload.',
      };
    }

    if (!('ok' in payload) || payload.ok !== true || !('usage' in payload)) {
      return {
        ok: false,
        status: 502,
        error: 'Materials consumption backend returned no usage payload.',
      };
    }

    return {
      ok: true,
      usage: payload.usage as {
        id: string;
        consumed: number;
        unit: string;
        cost: number;
        remainingInventory: number;
      },
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        error: 'Materials consumption backend timed out.',
      };
    }

    return {
      ok: false,
      status: 503,
      error: 'Materials consumption backend is temporarily unavailable.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
