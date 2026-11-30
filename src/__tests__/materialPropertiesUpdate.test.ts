import { beforeEach, describe, expect, it, vi } from 'vitest';

const baseExistingMaterial = {
  id: 'mat-1',
  name: 'Existing material',
  sku: 'MAT-001',
  categoryId: 'cat-1',
  thickness: null,
  density: null,
  purchasePrice: null,
  salePrice: null,
  salePriceMode: 'amount',
  salePricePercent: null,
  wastePercent: 0,
  formatId: null,
  formatName: null,
  width_mm: null,
  height_mm: null,
  materialType: null,
  consumptionRate: null,
  isTemplate: false,
  primarySupplierId: null,
  active: true,
  unit: 'pcs',
  consumptionType: 'DIRECT',
  stock: 0,
  minStock: 0,
  notes: null,
  finishType: null,
  packagingLabel: null,
  packagingQty: null,
  packagingPrice: null,
  properties: { color: 'alb', whiteness: 92 },
  compatibleMethods: [],
  category: {
    id: 'cat-1',
    name: 'paper',
    description: null,
    requiresThickness: false,
    requiresDensity: false,
    requiresPricePerSqm: false,
    requiresPricePerMeter: false,
    requiresPricePerUnit: false,
    requiresWastePercent: false,
    active: true,
  },
  primarySupplier: null,
  materialSuppliers: [],
  consumption: [],
  createdAt: new Date(),
  updatedAt: new Date(),
};

const { findUniqueMock, updateMock, materialCategoryFindUniqueMock, materialCategoryFindFirstMock, supplierFindManyMock, printMethodFindManyMock, formatFindUniqueMock } = vi.hoisted(() => ({
  findUniqueMock: vi.fn(async ({ where }: { where: { id?: string; sku?: string } }) => {
    if (where.id === 'mat-1') {
      return {
        id: 'mat-1',
        name: 'Existing material',
        sku: 'MAT-001',
        categoryId: 'cat-1',
        thickness: null,
        density: null,
        purchasePrice: null,
        salePrice: null,
        salePriceMode: 'amount',
        salePricePercent: null,
        wastePercent: 0,
        formatId: null,
        formatName: null,
        width_mm: null,
        height_mm: null,
        materialType: null,
        consumptionRate: null,
        isTemplate: false,
        primarySupplierId: null,
        active: true,
        unit: 'pcs',
        consumptionType: 'DIRECT',
        stock: 0,
        minStock: 0,
        notes: null,
        finishType: null,
        packagingLabel: null,
        packagingQty: null,
        packagingPrice: null,
        properties: { color: 'alb', whiteness: 92 },
        compatibleMethods: [],
        category: {
          id: 'cat-1',
          name: 'paper',
          description: null,
          requiresThickness: false,
          requiresDensity: false,
          requiresPricePerSqm: false,
          requiresPricePerMeter: false,
          requiresPricePerUnit: false,
          requiresWastePercent: false,
          active: true,
        },
        primarySupplier: null,
        materialSuppliers: [],
        consumption: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    }

    return null;
  }),
  updateMock: vi.fn(async (_args?: { data?: { properties?: Record<string, unknown> | null } }) => ({
    id: 'mat-1',
    name: 'Existing material',
    sku: 'MAT-001',
    categoryId: 'cat-1',
    thickness: null,
    density: null,
    purchasePrice: null,
    salePrice: null,
    salePriceMode: 'amount',
    salePricePercent: null,
    wastePercent: 0,
    formatId: null,
    formatName: null,
    width_mm: null,
    height_mm: null,
    materialType: null,
    consumptionRate: null,
    isTemplate: false,
    primarySupplierId: null,
    active: true,
    unit: 'pcs',
    consumptionType: 'DIRECT',
    stock: 0,
    minStock: 0,
    notes: null,
    finishType: null,
    packagingLabel: null,
    packagingQty: null,
    packagingPrice: null,
    properties: { color: 'galben' },
    compatibleMethods: [],
    category: {
      id: 'cat-1',
      name: 'paper',
      description: null,
      requiresThickness: false,
      requiresDensity: false,
      requiresPricePerSqm: false,
      requiresPricePerMeter: false,
      requiresPricePerUnit: false,
      requiresWastePercent: false,
      active: true,
    },
    primarySupplier: null,
    materialSuppliers: [],
    consumption: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  })),
  materialCategoryFindUniqueMock: vi.fn(async () => ({
    id: 'cat-1',
    requiresPricePerSqm: false,
    requiresPricePerMeter: false,
    requiresPricePerUnit: false,
  })),
  materialCategoryFindFirstMock: vi.fn(async () => ({ id: 'cat-1' })),
  supplierFindManyMock: vi.fn(async () => []),
  printMethodFindManyMock: vi.fn(async () => []),
  formatFindUniqueMock: vi.fn(async () => null),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    material: {
      findUnique: findUniqueMock,
      findMany: vi.fn(async () => []),
      update: updateMock,
    },
    materialCategory: {
      findUnique: materialCategoryFindUniqueMock,
      findFirst: materialCategoryFindFirstMock,
    },
    supplier: {
      findMany: supplierFindManyMock,
    },
    printMethod: {
      findMany: printMethodFindManyMock,
    },
    format: {
      findUnique: formatFindUniqueMock,
    },
  },
}));

import { updateMaterial } from '@/modules/materials/server';

describe('materials server - properties update semantics', () => {
  beforeEach(() => {
    updateMock.mockClear();
    findUniqueMock.mockClear();
  });

  it('preserves the existing properties when the field is omitted', async () => {
    (updateMock as any).mockImplementationOnce(async ({ data }: { data: { properties?: Record<string, unknown> | null } }) => ({
      ...baseExistingMaterial,
      properties: data.properties ?? { color: 'alb', whiteness: 92 },
    }));

    const result = await updateMaterial('mat-1', {
      name: 'Existing material',
    });

    expect(result.properties).toEqual({ color: 'alb', whiteness: 92 });
  });

  it('replaces properties instead of merging old values', async () => {
    (updateMock as any).mockImplementationOnce(async ({ data }: { data: { properties?: Record<string, unknown> | null } }) => ({
      ...baseExistingMaterial,
      properties: data.properties,
    }));

    const result = await updateMaterial('mat-1', {
      properties: {
        color: 'galben',
      },
    });

    expect(result.properties).toEqual({ color: 'galben' });
    expect(result.properties).not.toHaveProperty('whiteness');
  });

  it('clears properties when null is explicitly provided', async () => {
    (updateMock as any).mockImplementationOnce(async ({ data }: { data: { properties?: Record<string, unknown> | null } }) => ({
      ...baseExistingMaterial,
      properties: data.properties,
    }));

    const result = await updateMaterial('mat-1', {
      properties: null,
    });

    expect(result.properties).toBeNull();
  });
});
