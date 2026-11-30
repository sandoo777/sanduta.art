import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  EquipmentTypeCatalog,
  filterEquipmentCatalogByStatus,
  getEquipmentTypeApiError,
} from '@/app/admin/machines/_components/EquipmentTypeCatalog';
import {
  EQUIPMENT_TYPE_CATALOG,
  validateEquipmentTypeCatalog,
  filterEquipmentCatalog,
  getEquipmentCatalogChildren,
} from '@/modules/machines/catalog/equipmentTypeCatalog';

describe('EQP-025A equipment type catalog', () => {
  it('has unique IDs and valid non-cyclic parent-child relations', () => {
    expect(validateEquipmentTypeCatalog(EQUIPMENT_TYPE_CATALOG)).toEqual([]);

    const ids = EQUIPMENT_TYPE_CATALOG.map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const node of EQUIPMENT_TYPE_CATALOG) {
      if (node.parentId !== null) {
        expect(ids).toContain(node.parentId);
      }
    }
  });

  it('finds approved types and includes their ancestors for search', () => {
    const laser = filterEquipmentCatalog(EQUIPMENT_TYPE_CATALOG, 'Laser');
    expect(laser.some((node) => node.id === 'eqp.type.digital-sheet-color')).toBe(false);
    expect(laser.some((node) => node.id === 'eqp.type.laser-co2-cutting')).toBe(true);

    const uv = filterEquipmentCatalog(EQUIPMENT_TYPE_CATALOG, 'UV Flatbed');
    expect(uv.some((node) => node.id === 'eqp.type.uv-flatbed')).toBe(true);
  });

  it('renders search and catalogue types without physical machines', () => {
    render(<EquipmentTypeCatalog />);

    expect(screen.getByRole('heading', { name: 'Administrare arbore' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Caută tip'), {
      target: { value: 'UV DTF' },
    });

    expect(screen.getAllByText('UV DTF').length).toBeGreaterThan(0);
  });

  it('supports expand/collapse controls and parent-child children', () => {
    render(<EquipmentTypeCatalog />);

    const digital = screen.getByRole('button', { name: 'Restrânge Tipar digital' });
    fireEvent.click(digital);
    expect(screen.queryByText('Alimentare cu coală')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Extinde Tipar digital' }));
    expect(screen.getByText('Alimentare cu coală')).toBeInTheDocument();

    expect(getEquipmentCatalogChildren(EQUIPMENT_TYPE_CATALOG, 'eqp.feeding.sheet').length).toBeGreaterThan(0);
  });

  it('maps exact permission and validation API statuses', () => {
    expect(getEquipmentTypeApiError(401)).toMatch(/Sesiune/i);
    expect(getEquipmentTypeApiError(403)).toMatch(/Permisiunea/i);
    expect(getEquipmentTypeApiError(409, { error: 'Codul există deja.' })).toBe('Codul există deja.');
    expect(getEquipmentTypeApiError(500, { error: 'Database unavailable' })).toBe('Database unavailable');
  });

  it('filters active and archived persistent nodes', () => {
    const nodes = [
      { id: 'active', parentId: null, name: 'Active', kind: 'family' as const, tags: ['activ'] },
      { id: 'archived', parentId: null, name: 'Archived', kind: 'family' as const, tags: ['arhivat'] },
    ];

    expect(filterEquipmentCatalogByStatus(nodes, 'active').map((node) => node.id)).toEqual(['active']);
    expect(filterEquipmentCatalogByStatus(nodes, 'archived').map((node) => node.id)).toEqual(['archived']);
    expect(filterEquipmentCatalogByStatus(nodes, 'all')).toEqual(nodes);
  });
});
