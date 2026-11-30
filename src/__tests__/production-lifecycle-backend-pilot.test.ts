import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProductionController } from '../../backend/src/production/production.controller';
import {
  getProductionLifecycleBackendBaseUrl,
  isProductionLifecycleBackendDelegationEnabled,
  transitionProductionJobStatusFromBackend,
} from '@/modules/production/infrastructure/productionLifecycleBackendClient';

describe('production lifecycle backend delegation', () => {
  const originalFlag = process.env.PRODUCTION_LIFECYCLE_BACKEND_DELEGATION;
  const originalBaseUrl = process.env.PRODUCTION_LIFECYCLE_BACKEND_BASE_URL;
  const originalToken = process.env.PRODUCTION_LIFECYCLE_BACKEND_TOKEN;

  beforeEach(() => {
    delete process.env.PRODUCTION_LIFECYCLE_BACKEND_DELEGATION;
    delete process.env.PRODUCTION_LIFECYCLE_BACKEND_BASE_URL;
    delete process.env.PRODUCTION_LIFECYCLE_BACKEND_TOKEN;
    process.env.BACKEND_HOST = '127.0.0.1';
    process.env.BACKEND_PORT = '4100';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (originalFlag === undefined) {
      delete process.env.PRODUCTION_LIFECYCLE_BACKEND_DELEGATION;
    } else {
      process.env.PRODUCTION_LIFECYCLE_BACKEND_DELEGATION = originalFlag;
    }

    if (originalBaseUrl === undefined) {
      delete process.env.PRODUCTION_LIFECYCLE_BACKEND_BASE_URL;
    } else {
      process.env.PRODUCTION_LIFECYCLE_BACKEND_BASE_URL = originalBaseUrl;
    }

    if (originalToken === undefined) {
      delete process.env.PRODUCTION_LIFECYCLE_BACKEND_TOKEN;
    } else {
      process.env.PRODUCTION_LIFECYCLE_BACKEND_TOKEN = originalToken;
    }

    delete process.env.BACKEND_HOST;
    delete process.env.BACKEND_PORT;
    vi.restoreAllMocks();
  });

  it('keeps delegation disabled by default', () => {
    expect(isProductionLifecycleBackendDelegationEnabled()).toBe(false);
  });

  it('accepts only localhost backend destinations', () => {
    process.env.PRODUCTION_LIFECYCLE_BACKEND_BASE_URL = 'http://127.0.0.1:4100';
    expect(getProductionLifecycleBackendBaseUrl()).toBe('http://127.0.0.1:4100');

    expect(() => {
      process.env.PRODUCTION_LIFECYCLE_BACKEND_BASE_URL = 'https://example.com';
      getProductionLifecycleBackendBaseUrl();
    }).toThrow(/localhost/i);
  });

  it('returns a fail-closed 503 response when the backend is unavailable', async () => {
    process.env.PRODUCTION_LIFECYCLE_BACKEND_BASE_URL = 'http://127.0.0.1:4100';
    process.env.PRODUCTION_LIFECYCLE_BACKEND_TOKEN = 'local-dev-secret';

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));

    const result = await transitionProductionJobStatusFromBackend({
      jobId: 'job-1',
      nextStatus: 'IN_PROGRESS',
      actorUserId: 'admin-1',
    });

    expect(result).toMatchObject({ ok: false, status: 503 });
    if (result.ok) {
      expect.fail('result should be a failure');
    }
    expect(result.error).toMatch(/temporarily unavailable/i);
  });

  it('rejects a missing backend token for loopback requests', async () => {
    const controller = new ProductionController({
      transitionStatus: vi.fn(),
    } as never);

    await expect(
      controller.transitionStatus(
        'job-1',
        { nextStatus: 'IN_PROGRESS' },
        { headers: {}, ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' } } as never,
      )
    ).rejects.toMatchObject({ response: { statusCode: 401 } });
  });

  it('rejects an invalid backend token for loopback requests', async () => {
    const controller = new ProductionController({
      transitionStatus: vi.fn(),
    } as never);

    await expect(
      controller.transitionStatus(
        'job-1',
        { nextStatus: 'IN_PROGRESS' },
        {
          headers: { 'x-sanduta-backend-token': 'wrong-token' },
          ip: '127.0.0.1',
          socket: { remoteAddress: '127.0.0.1' },
        } as never,
      )
    ).rejects.toMatchObject({ response: { statusCode: 401 } });
  });

  it('blocks the pilot endpoint in production mode', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = 'production';

    try {
      const controller = new ProductionController({
        transitionStatus: vi.fn(),
      } as never);

      await expect(
        controller.transitionStatus(
          'job-1',
          { nextStatus: 'IN_PROGRESS' },
          { headers: {}, ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' } } as never,
        )
      ).rejects.toMatchObject({ response: { statusCode: 403 } });
    } finally {
      if (previousNodeEnv === undefined) {
        delete env.NODE_ENV;
      } else {
        env.NODE_ENV = previousNodeEnv;
      }
    }
  });
});
