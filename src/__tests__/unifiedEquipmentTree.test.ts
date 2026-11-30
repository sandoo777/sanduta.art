import { describe, expect, it } from 'vitest';
import {
  getCatalogEnumForCode,
  getMachineCatalogTargets,
  isConcreteEquipmentTypeNode,
} from '@/modules/machines/unifiedEquipmentTree';
import { EQUIPMENT_TYPE_CATALOG } from '@/modules/machines/catalog/equipmentTypeCatalog';

describe('unified equipment tree', () => {
  it('maps existing Machine enum values only to known catalog targets', () => {
    expect(getCatalogEnumForCode('eqp.type.digital-sheet-color')).toBe('DIGITAL_COLOR');
    expect(getCatalogEnumForCode('eqp.type.uv-flatbed')).toBe('UV');
    expect(getCatalogEnumForCode('eqp.family.finishing')).toBeNull();
  });

  it('keeps unmapped machines in Neclasificate instead of inventing a type', () => {
    const machine = { id: 'm1', name: 'Unknown', type: 'Custom', equipmentType: 'CUSTOM' as never, active: true } as never;
    expect(getMachineCatalogTargets(machine)).toEqual([]);
  });

  it('keeps explicit null catalog relation in Neclasificate', () => {
    const machine = {
      id: 'm-null', name: 'Unclassified', type: 'Custom E2E', equipmentType: 'DIGITAL_COLOR',
      equipmentTypeCatalogItemId: null, active: true,
    } as never;
    expect(getMachineCatalogTargets(machine)).toEqual([]);
  });

  it('only exposes add-machine actions for concrete catalog nodes', () => {
    const family = EQUIPMENT_TYPE_CATALOG.find((node) => node.id === 'eqp.family.digital')!;
    const type = EQUIPMENT_TYPE_CATALOG.find((node) => node.id === 'eqp.type.digital-sheet-color')!;
    expect(isConcreteEquipmentTypeNode(family)).toBe(false);
    expect(isConcreteEquipmentTypeNode(type)).toBe(true);
  });

  it('includes finishing family and finishing subtypes without creating machines', () => {
    expect(EQUIPMENT_TYPE_CATALOG.some((node) => node.id === 'eqp.family.finishing')).toBe(true);
    expect(EQUIPMENT_TYPE_CATALOG.some((node) => node.id === 'eqp.type.finishing-lamination')).toBe(true);
  });

  it('uses the persistent catalog relation before the legacy enum fallback', () => {
    const machine = {
      id: 'm2', name: 'Mapped', type: 'UV', equipmentType: 'UV', active: true,
      equipmentTypeCatalogItem: { id: 'catalog-1', code: 'eqp.type.uv-flatbed', kind: 'EQUIPMENT_TYPE' },
    } as never;
    expect(getMachineCatalogTargets(machine)).toEqual(['eqp.type.uv-flatbed']);
  });
});
