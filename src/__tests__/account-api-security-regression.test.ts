import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/rate-limit', () => ({
  RATE_LIMITS: {
    API_GENERAL: 'api_general',
    API_STRICT: 'api_strict',
  },
  rateLimit: vi.fn(async () => ({ allowed: true })),
}));

vi.mock('@/lib/audit-log', () => ({
  AUDIT_ACTIONS: {
    FILE_DELETE: 'FILE_DELETE',
    SESSION_REVOKE: 'SESSION_REVOKE',
  },
  logAuditAction: vi.fn(async () => undefined),
}));

vi.mock('@/lib/auth-middleware', () => ({
  withAuth:
    (handler: (request: NextRequest, context: { params: Promise<Record<string, string | string[] | undefined>>; user: { id: string; email: string; name: string; role: string } }) => Promise<Response>) =>
    async (request: NextRequest, context: { params: Promise<Record<string, string | string[] | undefined>> }) =>
      handler(request, {
        ...context,
        user: {
          id: 'user-1',
          email: 'user-1@test.local',
          name: 'User One',
          role: 'VIEWER',
        },
      }),
  resolveRouteParamValue: async (
    params: Promise<Record<string, string | string[] | undefined>> | Record<string, string | string[] | undefined>,
    key: string,
  ) => {
    const resolved = params instanceof Promise ? await params : params;
    const value = resolved[key];
    if (Array.isArray(value)) {
      return value[0] ?? '';
    }
    return value ?? '';
  },
}));

vi.mock('@/lib/auth-helpers', () => ({
  requireAuth: vi.fn(async () => ({
    user: { id: 'user-1', email: 'user-1@test.local', role: 'VIEWER' },
    error: null,
  })),
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  createErrorResponse: vi.fn((message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  ),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    userFile: {
      findFirst: vi.fn(),
      delete: vi.fn(),
    },
    userSession: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    order: {
      findFirst: vi.fn(),
    },
    userPreferences: {
      upsert: vi.fn(),
    },
  },
}));

import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-helpers';
import { GET as getFileById, DELETE as deleteFileById } from '@/app/api/account/files/[fileId]/route';
import { DELETE as revokeSession } from '@/app/api/account/security/sessions/[sessionId]/route';
import { GET as downloadInvoice } from '@/app/api/account/invoices/[id]/download/route';
import { PUT as updatePreferences } from '@/app/api/account/settings/preferences/route';

describe('Account API security regressions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 400 for missing fileId param on file GET', async () => {
    const response = await getFileById(new NextRequest('http://localhost/api/account/files/'), {
      params: Promise.resolve({}),
    });

    expect(response.status).toBe(400);
    expect(prisma.userFile.findFirst).not.toHaveBeenCalled();
  });

  it('returns 404 for cross-user file delete (ownership enforced)', async () => {
    vi.mocked(prisma.userFile.findFirst).mockResolvedValue(null);

    const response = await deleteFileById(new NextRequest('http://localhost/api/account/files/file-2', { method: 'DELETE' }), {
      params: Promise.resolve({ fileId: 'file-2' }),
    });

    expect(response.status).toBe(404);
    expect(prisma.userFile.delete).not.toHaveBeenCalled();
  });

  it('returns 400 for missing sessionId on session revoke', async () => {
    const response = await revokeSession(new NextRequest('http://localhost/api/account/security/sessions/', { method: 'DELETE' }), {
      params: Promise.resolve({}),
    });

    expect(response.status).toBe(400);
    expect(prisma.userSession.findFirst).not.toHaveBeenCalled();
  });

  it('returns 404 for invoice download when order does not belong to user', async () => {
    vi.mocked(prisma.order.findFirst).mockResolvedValue(null);

    const response = await downloadInvoice(
      new NextRequest('http://localhost/api/account/invoices/order-2/download'),
      { params: Promise.resolve({ id: 'order-2' }) },
    );

    expect(response.status).toBe(404);
  });

  it('propagates unauthorized response from requireAuth for invoice download', async () => {
    vi.mocked(requireAuth).mockResolvedValueOnce({
      user: null,
      error: new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    } as never);

    const response = await downloadInvoice(
      new NextRequest('http://localhost/api/account/invoices/order-3/download'),
      { params: Promise.resolve({ id: 'order-3' }) },
    );

    expect(response.status).toBe(401);
    expect(prisma.order.findFirst).not.toHaveBeenCalled();
  });

  it('updates preferences through userPreferences upsert keyed by userId', async () => {
    vi.mocked(prisma.userPreferences.upsert).mockResolvedValue({} as never);

    const response = await updatePreferences(
      new NextRequest('http://localhost/api/account/settings/preferences', {
        method: 'PUT',
        body: JSON.stringify({ language: 'EN' }),
        headers: { 'content-type': 'application/json' },
      }),
    );

    expect(response.status).toBe(200);
    expect(prisma.userPreferences.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1' },
        create: expect.objectContaining({ userId: 'user-1', language: 'EN' }),
        update: expect.objectContaining({ language: 'EN' }),
      }),
    );
  });
});
