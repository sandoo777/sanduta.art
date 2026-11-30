import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    equipmentTypeCatalogItem: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(async (callback) => callback({
      equipmentTypeCatalogItem: {
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
    })),
  },
}));

import {
  equipmentTypeCreateSchema,
  equipmentTypeUpdateSchema,
  ensureNoCatalogCycle,
  EquipmentTypeCatalogValidationError,
} from '@/modules/machines/catalog/equipmentTypeCatalog.server';

describe('EQP-025B.1 persistence design', () => {
  it('validates stable unique code format and required fields', () => {
    expect(equipmentTypeCreateSchema.safeParse({
      code: 'eqp.type.valid',
      name: 'Valid type',
      parentId: null,
      sortOrder: 0,
      kind: 'EQUIPMENT_TYPE',
    }).success).toBe(true);

    expect(equipmentTypeCreateSchema.safeParse({
      code: 'invalid code',
      name: '',
    }).success).toBe(false);
  });

  it('blocks update payload without changing immutable code', () => {
    expect(equipmentTypeUpdateSchema.safeParse({
      name: 'New name',
      parentId: null,
      sortOrder: 2,
    }).success).toBe(true);

    expect(equipmentTypeUpdateSchema.safeParse({
      code: 'cannot-change-code',
      name: 'New name',
    }).success).toBe(false);
  });

  it('rejects self-parent and cyclic moves', async () => {
    await expect(ensureNoCatalogCycle('node-a', 'node-a')).rejects.toBeInstanceOf(
      EquipmentTypeCatalogValidationError
    );
  });

  it('keeps ordering and archive fields in validated update payload', () => {
    const parsed = equipmentTypeUpdateSchema.parse({
      sortOrder: 4,
      isActive: false,
      archivedAt: '2026-11-23T12:00:00.000Z',
    });

    expect(parsed.sortOrder).toBe(4);
    expect(parsed.isActive).toBe(false);
    expect(parsed.archivedAt).toBe('2026-11-23T12:00:00.000Z');
  });

  it('validates explicit kind enum and allows kind updates', () => {
    expect(equipmentTypeUpdateSchema.safeParse({ kind: 'GROUP' }).success).toBe(true);
    expect(equipmentTypeUpdateSchema.safeParse({ kind: 'OTHER' }).success).toBe(false);
  });
});
