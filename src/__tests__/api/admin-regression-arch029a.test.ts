import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const requireRoleMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-helpers', () => ({
  requireRole: requireRoleMock,
}));

vi.mock('@/lib/logger', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
  logApiError: vi.fn(),
  createErrorResponse: vi.fn((message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), { status })
  ),
}));

const getMaterialByIdMock = vi.hoisted(() => vi.fn());
vi.mock('@/modules/materials/server', () => ({
  getMaterialById: getMaterialByIdMock,
  MaterialApiValidationError: class MaterialApiValidationError extends Error {
    status: number;
    errors: Array<{ field: string; message: string }>;

    constructor(message: string, status = 400, errors: Array<{ field: string; message: string }> = []) {
      super(message);
      this.status = status;
      this.errors = errors;
    }
  },
}));

const prismaMock = vi.hoisted(() => ({
  material: {
    findFirst: vi.fn(),
  },
  systemSetting: {
    findFirst: vi.fn(),
    upsert: vi.fn(),
    create: vi.fn(),
    deleteMany: vi.fn(),
  },
}));

vi.mock('@/lib/prisma', () => ({
  prisma: prismaMock,
}));

const backupEngineMock = vi.hoisted(() => ({
  listBackups: vi.fn(),
  getBasePath: vi.fn(() => '/tmp/backups'),
  backupDatabase: vi.fn(),
  backupFiles: vi.fn(),
  backupConfig: vi.fn(),
  createFullBackup: vi.fn(),
  calculateChecksum: vi.fn(),
  saveMetadata: vi.fn(),
}));

vi.mock('@/modules/backup/useBackupEngine', () => ({
  BackupCategory: {
    DATABASE: 'DATABASE',
    FILES: 'FILES',
    CONFIG: 'CONFIG',
    LOGS: 'LOGS',
    FULL: 'FULL',
  },
  BackupStatus: {
    COMPLETED: 'COMPLETED',
  },
  BackupType: {
    MANUAL: 'MANUAL',
  },
  BackupEngine: backupEngineMock,
}));

const mkdirMock = vi.hoisted(() => vi.fn());
vi.mock('fs', () => ({
  default: {
    promises: {
      mkdir: mkdirMock,
    },
  },
  promises: {
    mkdir: mkdirMock,
  },
}));

import { POST as copyMaterial } from '@/app/api/admin/materials/[id]/copy/route';
import { POST as backupsPost } from '@/app/api/admin/backups/route';
import { GET as themeGet, POST as themePost } from '@/app/api/admin/theme/route';
import { POST as rollbackTheme } from '@/app/api/admin/theme/rollback/route';

describe('ARCH-029A admin route regression checks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireRoleMock.mockResolvedValue({
      user: { id: 'admin-1', role: 'ADMIN', email: 'admin@test.local' },
      error: null,
    });
  });

  it('materials copy returns normalized draft payload', async () => {
    prismaMock.material.findFirst.mockResolvedValueOnce(null);
    getMaterialByIdMock.mockResolvedValueOnce({
      id: 'mat-1',
      name: 'Foil',
      categoryId: 'cat-1',
      consumptionType: 'AREA_BASED',
      unit: 'M2',
      stock: 8,
      minStock: 2,
      purchasePrice: 12,
      salePrice: 20,
      salePriceMode: 'amount',
      salePricePercent: null,
      wastePercent: 3,
      thickness: null,
      density: null,
      formatId: null,
      formatName: null,
      width_mm: null,
      height_mm: null,
      colorName: null,
      colorCode: null,
      thumbnailUrl: null,
      macroTextureUrl: null,
      finishType: null,
      packagingLabel: null,
      packagingQty: null,
      packagingPrice: null,
      properties: { grade: 'A' },
      materialType: 'SUPORT_M2',
      consumptionRate: null,
      isTemplate: false,
      primarySupplierId: null,
      notes: null,
    });

    const response = await copyMaterial(
      new NextRequest('http://localhost:3000/api/admin/materials/mat-1/copy', { method: 'POST' }),
      { params: Promise.resolve({ id: 'mat-1' }) }
    );

    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.name).toBe('Foil (copy)');
    expect(payload.categoryId).toBe('cat-1');
    expect(payload.sku).toBeNull();
  });

  it('backups POST category DATABASE creates manual backup metadata', async () => {
    mkdirMock.mockResolvedValueOnce(undefined);
    backupEngineMock.backupDatabase.mockResolvedValueOnce({ size: 128, path: '/tmp/data.sql.gz.enc' });
    backupEngineMock.calculateChecksum.mockResolvedValueOnce('checksum-1');
    backupEngineMock.saveMetadata.mockResolvedValueOnce(undefined);

    const response = await backupsPost(
      new NextRequest('http://localhost:3000/api/admin/backups', {
        method: 'POST',
        body: JSON.stringify({ category: 'DATABASE' }),
        headers: { 'Content-Type': 'application/json' },
      })
    );

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.success).toBe(true);
    expect(backupEngineMock.backupDatabase).toHaveBeenCalledTimes(1);
    expect(backupEngineMock.saveMetadata).toHaveBeenCalledTimes(1);
  });

  it('theme save/load/rollback persists JSON through systemSetting', async () => {
    const themeConfig = {
      colors: { primary: '#112233' },
      typography: { heading: 'Merriweather' },
    };

    prismaMock.systemSetting.upsert
      .mockResolvedValueOnce({
        id: 's1',
        key: 'theme_draft',
        value: JSON.stringify(themeConfig),
        updatedAt: new Date('2026-01-01T10:00:00.000Z'),
      })
      .mockResolvedValueOnce({
        id: 's3',
        key: 'theme_published',
        value: JSON.stringify(themeConfig),
        updatedAt: new Date('2026-01-01T10:01:00.000Z'),
      })
      .mockResolvedValueOnce({
        id: 's4',
        key: 'theme_draft',
        value: JSON.stringify(themeConfig),
        updatedAt: new Date('2026-01-01T10:01:00.000Z'),
      });

    prismaMock.systemSetting.findFirst
      .mockResolvedValueOnce({
        id: 's2',
        key: 'theme_draft',
        value: JSON.stringify(themeConfig),
        updatedAt: new Date('2026-01-01T10:00:00.000Z'),
      })
      .mockResolvedValueOnce({
        id: 'backup-1',
        key: 'theme_backup_1',
        value: JSON.stringify(themeConfig),
        updatedAt: new Date('2026-01-01T09:00:00.000Z'),
      })
      .mockResolvedValueOnce(null);

    const saveRes = await themePost(
      new NextRequest('http://localhost:3000/api/admin/theme', {
        method: 'POST',
        body: JSON.stringify({ theme: themeConfig }),
        headers: { 'Content-Type': 'application/json' },
      })
    );
    expect(saveRes.status).toBe(200);

    const getRes = await themeGet(
      new NextRequest('http://localhost:3000/api/admin/theme?version=draft', { method: 'GET' })
    );
    expect(getRes.status).toBe(200);
    const getData = await getRes.json();
    expect(getData.theme).toEqual(themeConfig);

    const rollbackRes = await rollbackTheme(
      new NextRequest('http://localhost:3000/api/admin/theme/rollback', {
        method: 'POST',
        body: JSON.stringify({ versionId: 'theme_backup_1' }),
        headers: { 'Content-Type': 'application/json' },
      })
    );

    expect(rollbackRes.status).toBe(200);
    const rollbackData = await rollbackRes.json();
    expect(rollbackData.success).toBe(true);
    expect(rollbackData.theme).toEqual(themeConfig);
  });
});
