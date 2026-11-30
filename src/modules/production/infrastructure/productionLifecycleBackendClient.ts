import type { ProductionJobStatusTransitionRecord } from '@/modules/production/application/transitionProductionJobStatus';
import { buildDelegatedIdentityHeaders } from '@/lib/backend-delegated-auth';

export const PRODUCTION_LIFECYCLE_BACKEND_FLAG = 'PRODUCTION_LIFECYCLE_BACKEND_DELEGATION';
export const PRODUCTION_LIFECYCLE_BACKEND_BASE_URL = 'PRODUCTION_LIFECYCLE_BACKEND_BASE_URL';
export const PRODUCTION_LIFECYCLE_BACKEND_TOKEN = 'PRODUCTION_LIFECYCLE_BACKEND_TOKEN';

export type ProductionLifecycleTransitionInput = {
  jobId: string;
  nextStatus: string;
  actorUserId: string;
  actorEmail?: string;
  actorRole?: string;
  machineId?: string | null;
  printMethodId?: string | null;
  materialId?: string | null;
  assignedToId?: string | null;
};

export type ProductionLifecycleBackendResponse =
  | {
      ok: true;
      job: ProductionJobStatusTransitionRecord;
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

export function isProductionLifecycleBackendDelegationEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') {
    return false;
  }

  const value = (process.env.PRODUCTION_LIFECYCLE_BACKEND_DELEGATION ?? '0').trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

export function getProductionLifecycleBackendBaseUrl(): string {
  const configuredUrl =
    process.env.PRODUCTION_LIFECYCLE_BACKEND_BASE_URL ??
    process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL ??
    process.env.NESTJS_BACKEND_BASE_URL ??
    `http://${process.env.BACKEND_HOST ?? '127.0.0.1'}:${process.env.BACKEND_PORT ?? '4100'}`;

  if (!configuredUrl || !configuredUrl.trim()) {
    throw new Error('Production lifecycle backend base URL is not configured.');
  }

  try {
    const url = new URL(configuredUrl);

    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error('Production lifecycle backend URL must use http or https.');
    }

    if (!isLocalHostname(url.hostname)) {
      throw new Error('Production lifecycle backend URL must stay on localhost for the development pilot.');
    }

    return url.origin;
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Production lifecycle backend base URL is invalid.');
    }

    throw error instanceof Error ? error : new Error('Production lifecycle backend base URL is invalid.');
  }
}

export function getProductionLifecycleBackendToken(): string {
  const token =
    process.env.PRODUCTION_LIFECYCLE_BACKEND_TOKEN ??
    process.env.BACKEND_SHARED_SECRET ??
    process.env.NESTJS_BACKEND_SHARED_SECRET;

  if (!token || !token.trim()) {
    throw new Error('Production lifecycle backend token is not configured.');
  }

  return token.trim();
}

export async function transitionProductionJobStatusFromBackend(
  input: ProductionLifecycleTransitionInput,
): Promise<ProductionLifecycleBackendResponse> {
  const baseUrl = getProductionLifecycleBackendBaseUrl();
  const endpoint = new URL(`/dev/production-jobs/${encodeURIComponent(input.jobId)}/status`, baseUrl).toString();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const delegatedHeaders = buildDelegatedIdentityHeaders({
      userId: input.actorUserId,
      email: input.actorEmail ?? input.actorUserId,
      role: input.actorRole ?? 'ADMIN',
      scope: 'production-lifecycle',
    });

    const response = await fetch(endpoint, {
      method: 'PATCH',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...delegatedHeaders,
      },
      body: JSON.stringify({
        nextStatus: input.nextStatus,
        actorUserId: input.actorUserId,
        machineId: input.machineId,
        printMethodId: input.printMethodId,
        materialId: input.materialId,
        assignedToId: input.assignedToId,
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
          : `Production lifecycle backend request failed with status ${response.status}.`;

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
        error: 'Production lifecycle backend returned an invalid payload.',
      };
    }

    return {
      ok: true,
      job: payload as ProductionJobStatusTransitionRecord,
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        error: 'Production lifecycle backend timed out.',
      };
    }

    return {
      ok: false,
      status: 503,
      error: 'Production lifecycle backend is temporarily unavailable.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
