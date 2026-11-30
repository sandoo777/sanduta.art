import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  sendPurchaseOrderEmail: vi.fn(),
  applyPoStatusTransition: vi.fn(),
  restoreBackup: vi.fn(),
  purchaseOrderFindUnique: vi.fn(),
  purchaseOrderUpdate: vi.fn(),
  purchaseOrderEventCreate: vi.fn(),
  notificationCreateMany: vi.fn(),
  userFindMany: vi.fn(),
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
  logApiError: vi.fn(),
}));

vi.mock('@/lib/auth-helpers', () => ({
  requireRole: mocks.requireRole,
}));

vi.mock('@/lib/email', () => ({
  sendPurchaseOrderEmail: mocks.sendPurchaseOrderEmail,
}));

vi.mock('@/modules/purchasing/reorder', () => ({
  applyPoStatusTransition: mocks.applyPoStatusTransition,
}));

vi.mock('@/modules/backup/useRestore', () => ({
  RestoreEngine: {
    restore: mocks.restoreBackup,
  },
}));

vi.mock('@/lib/logger', () => ({
  logger: mocks.logger,
  logApiError: mocks.logApiError,
  createErrorResponse: (message: string, status = 500, details?: unknown) =>
    NextResponse.json({ error: message, details: details ?? null }, { status }),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    purchaseOrder: {
      findUnique: mocks.purchaseOrderFindUnique,
      update: mocks.purchaseOrderUpdate,
    },
    purchaseOrderEvent: {
      create: mocks.purchaseOrderEventCreate,
    },
    notification: {
      createMany: mocks.notificationCreateMany,
    },
    user: {
      findMany: mocks.userFindMany,
    },
  },
}));

import { POST as sendPurchaseOrder } from '@/app/api/purchase-orders/[id]/send/route';
import { PATCH as patchPlatformSettings } from '@/app/api/admin/settings/platform/route';
import { POST as restoreBackup } from '@/app/api/admin/backups/restore/route';
import { DELETE as deleteBackup } from '@/app/api/admin/backups/[id]/route';

describe('REL-001 admin API reliability regressions', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.requireRole.mockResolvedValue({
      user: { id: 'admin-1', role: 'ADMIN', email: 'admin@test.local' },
      error: null,
    });

    mocks.applyPoStatusTransition.mockReturnValue('SENT');
    mocks.sendPurchaseOrderEmail.mockResolvedValue({ success: true });

    mocks.purchaseOrderFindUnique.mockResolvedValue({
      id: 'po-1',
      poNumber: 'PO-001',
      supplierId: 'sup-1',
      status: 'PENDING_APPROVAL',
      attempts: 0,
      expectedDeliveryDate: null,
      supplier: {
        email: 'supplier@test.local',
        website: null,
        phones: [],
        preferredChannel: 'email',
      },
      lines: [
        {
          materialId: 'mat-1',
          quantity: 10,
          unit: 'unit',
          material: { sku: 'SKU-1' },
        },
      ],
    });

    mocks.purchaseOrderUpdate.mockResolvedValue({ id: 'po-1', status: 'SENT' });
    mocks.purchaseOrderEventCreate.mockResolvedValue({ id: 'evt-1' });
    mocks.notificationCreateMany.mockResolvedValue({ count: 0 });
    mocks.userFindMany.mockResolvedValue([]);
    mocks.restoreBackup.mockResolvedValue({ success: true });
  });

  it('sends purchase order successfully and applies lifecycle transition', async () => {
    const response = await sendPurchaseOrder(
      new NextRequest('http://localhost/api/purchase-orders/po-1/send', { method: 'POST' }),
      { params: Promise.resolve({ id: 'po-1' }) }
    );

    expect(response.status).toBe(200);
    expect(mocks.applyPoStatusTransition).toHaveBeenCalledWith('PENDING_APPROVAL', 'send');
    expect(mocks.purchaseOrderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'po-1' },
        data: expect.objectContaining({ status: 'SENT' }),
      })
    );
    expect(mocks.purchaseOrderEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventType: 'SENT' }) })
    );
  });

  it('keeps current status and returns 502 when email send fails', async () => {
    mocks.sendPurchaseOrderEmail.mockResolvedValue({ success: false, error: { message: 'smtp down' } });

    const response = await sendPurchaseOrder(
      new NextRequest('http://localhost/api/purchase-orders/po-1/send', { method: 'POST' }),
      { params: Promise.resolve({ id: 'po-1' }) }
    );

    expect(response.status).toBe(502);
    expect(mocks.purchaseOrderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PENDING_APPROVAL' }),
      })
    );
    expect(mocks.purchaseOrderEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventType: 'SEND_FAILED' }) })
    );
  });

  it('does not persist partial state when transition throws', async () => {
    mocks.applyPoStatusTransition.mockImplementation(() => {
      throw new Error('Invalid PO status transition');
    });

    const response = await sendPurchaseOrder(
      new NextRequest('http://localhost/api/purchase-orders/po-1/send', { method: 'POST' }),
      { params: Promise.resolve({ id: 'po-1' }) }
    );

    expect(response.status).toBe(500);
    expect(mocks.purchaseOrderUpdate).not.toHaveBeenCalled();
    expect(mocks.purchaseOrderEventCreate).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventType: 'SENT' }) })
    );
  });

  it('rejects invalid platform PATCH payload', async () => {
    const response = await patchPlatformSettings(
      new NextRequest('http://localhost/api/admin/settings/platform', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify('invalid'),
      })
    );

    expect(response.status).toBe(400);
  });

  it('allows authorized platform nested patch and preserves sibling values', async () => {
    const response = await patchPlatformSettings(
      new NextRequest('http://localhost/api/admin/settings/platform', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          general: {
            brandColors: { primary: '#000000' },
          },
        }),
      })
    );

    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.settings.general.brandColors.primary).toBe('#000000');
    expect(body.settings.general.brandColors.secondary).toBe('#8B5CF6');
  });

  it('rejects backup restore with missing payload fields', async () => {
    const response = await restoreBackup(
      new NextRequest('http://localhost/api/admin/backups/restore', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ backupId: 'backup_1' }),
      })
    );

    expect(response.status).toBe(400);
    expect(mocks.restoreBackup).not.toHaveBeenCalled();
  });

  it('returns auth error for backup restore when role check fails', async () => {
    mocks.requireRole.mockResolvedValueOnce({
      user: null,
      error: NextResponse.json({ error: 'Forbidden: Insufficient permissions' }, { status: 403 }),
    });

    const response = await restoreBackup(
      new NextRequest('http://localhost/api/admin/backups/restore', { method: 'POST' })
    );

    expect(response.status).toBe(403);
  });

  it('rejects invalid backup id before filesystem mutation', async () => {
    const response = await deleteBackup(
      new NextRequest('http://localhost/api/admin/backups/../prod', { method: 'DELETE' }),
      { params: Promise.resolve({ id: '../prod' }) }
    );

    expect(response.status).toBe(400);
  });
});
