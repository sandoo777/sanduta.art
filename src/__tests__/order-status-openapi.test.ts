import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
}));

vi.mock('@/lib/auth-helpers', () => ({
  requireRole: mocks.requireRole.mockResolvedValue({
    user: { id: 'admin-1', email: 'admin@test.local', role: 'ADMIN' },
    error: null,
  }),
}));

vi.mock('@/modules/orders/infrastructure/orderStatusBackendClient', () => ({
  isOrdersLifecycleBackendDelegationEnabled: vi.fn(() => false),
  transitionOrderStatusFromBackend: vi.fn(),
}));

import { PATCH } from '@/app/api/admin/orders/[id]/status/route';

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

describe('order status OpenAPI contract', () => {
  it('defines canonical OpenAPI contract for admin order status transitions', () => {
    const raw = readFileSync(openApiPath, 'utf8');
    const doc = JSON.parse(raw);

    expect(doc.openapi).toMatch(/^3\./);

    const route = doc.paths['/api/admin/orders/{id}/status'];
    expect(route).toBeDefined();
    expect(route.patch.operationId).toBe('updateOrderStatus');

    const requestRef = route.patch.requestBody.content['application/json'].schema.$ref;
    const requestSchema = resolveRef<Record<string, unknown>>(doc, requestRef);
    expect(requestSchema.properties).toBeDefined();
    expect((requestSchema.properties as Record<string, unknown>).status).toBeDefined();

    const successRef = route.patch.responses['200'].content['application/json'].schema.$ref;
    const successSchema = resolveRef<Record<string, unknown>>(doc, successRef);
    expect((successSchema.properties as Record<string, unknown>).id).toBeDefined();
    expect((successSchema.properties as Record<string, unknown>).status).toBeDefined();
    expect((successSchema.properties as Record<string, unknown>).updatedAt).toBeDefined();

    const badRequestRef = route.patch.responses['400'].content['application/json'].schema.$ref;
    const badRequestSchema = resolveRef<Record<string, unknown>>(doc, badRequestRef);
    expect((badRequestSchema.properties as Record<string, unknown>).error).toBeDefined();
  });

  it('keeps runtime invalid-status behavior aligned with the documented contract', async () => {
    const response = await PATCH(
      new NextRequest('http://localhost/api/admin/orders/order-1/status', {
        method: 'PATCH',
        body: JSON.stringify({ status: 'INVALID_STATUS' }),
        headers: { 'Content-Type': 'application/json' },
      }),
      { params: Promise.resolve({ id: 'order-1' }) } as { params: Promise<{ id: string }> }
    );

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe('Invalid order status');
  });
});
