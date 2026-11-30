export type EquipmentCatalogKind =
  | 'family'
  | 'feeding'
  | 'technology'
  | 'capability'
  | 'category'
  | 'type';

export interface EquipmentCatalogNode {
  id: string;
  parentId: string | null;
  name: string;
  kind: EquipmentCatalogKind;
  description?: string;
  tags?: string[];
  sortOrder?: number;
  persistentId?: string;
  code?: string;
  persistentKind?: 'FAMILY' | 'GROUP' | 'EQUIPMENT_TYPE' | null;
}

export interface EquipmentCatalogSource {
  readonly nodes: readonly EquipmentCatalogNode[];
}

export const EQUIPMENT_TYPE_CATALOG: readonly EquipmentCatalogNode[] = [
  { id: 'eqp.family.digital', parentId: null, name: 'Tipar digital', kind: 'family', description: 'Imprimante digitale pentru coli, role și suporturi speciale.' },
  { id: 'eqp.feeding.sheet', parentId: 'eqp.family.digital', name: 'Alimentare cu coală', kind: 'feeding' },
  { id: 'eqp.tech.laser-toner', parentId: 'eqp.feeding.sheet', name: 'Laser / Toner', kind: 'technology', tags: ['laser', 'toner'] },
  { id: 'eqp.type.digital-sheet-color', parentId: 'eqp.tech.laser-toner', name: 'Digital Sheet Color', kind: 'type', description: 'Tipărire color pe coli formatate.' },
  { id: 'eqp.type.digital-sheet-mono', parentId: 'eqp.tech.laser-toner', name: 'Digital Sheet Mono', kind: 'type', description: 'Tipărire alb-negru pe coli formatate.' },
  { id: 'eqp.tech.photo-inkjet', parentId: 'eqp.feeding.sheet', name: 'Inkjet foto', kind: 'technology', tags: ['inkjet', 'photo'] },
  { id: 'eqp.type.photo-inkjet-sheet', parentId: 'eqp.tech.photo-inkjet', name: 'Inkjet foto pe coală', kind: 'type' },

  { id: 'eqp.family.wide-format', parentId: null, name: 'Wide Format', kind: 'family', description: 'Echipamente pentru role și suprafețe mari.' },
  { id: 'eqp.feeding.roll', parentId: 'eqp.family.wide-format', name: 'Alimentare rolă', kind: 'feeding' },
  { id: 'eqp.tech.eco-solvent', parentId: 'eqp.feeding.roll', name: 'Eco-solvent', kind: 'technology' },
  { id: 'eqp.type.eco-solvent-roll', parentId: 'eqp.tech.eco-solvent', name: 'Eco-solvent Roll', kind: 'type' },
  { id: 'eqp.tech.sublimation', parentId: 'eqp.feeding.roll', name: 'Sublimare', kind: 'technology' },
  { id: 'eqp.type.sublimation-roll', parentId: 'eqp.tech.sublimation', name: 'Sublimation Roll', kind: 'type' },
  { id: 'eqp.tech.uv-roll', parentId: 'eqp.feeding.roll', name: 'UV', kind: 'technology' },
  { id: 'eqp.type.uv-roll', parentId: 'eqp.tech.uv-roll', name: 'UV Roll', kind: 'type' },
  { id: 'eqp.feeding.flatbed', parentId: 'eqp.family.wide-format', name: 'Suport plat / Flatbed', kind: 'feeding' },
  { id: 'eqp.tech.uv-flatbed', parentId: 'eqp.feeding.flatbed', name: 'UV', kind: 'technology' },
  { id: 'eqp.type.uv-flatbed', parentId: 'eqp.tech.uv-flatbed', name: 'UV Flatbed', kind: 'type' },

  { id: 'eqp.family.transfer', parentId: null, name: 'Transfer / Textile', kind: 'family' },
  { id: 'eqp.tech.dtf', parentId: 'eqp.family.transfer', name: 'DTF', kind: 'technology' },
  { id: 'eqp.type.dtf-roll', parentId: 'eqp.tech.dtf', name: 'DTF', kind: 'type' },
  { id: 'eqp.type.dtg', parentId: 'eqp.tech.dtf', name: 'DTG / Textile direct', kind: 'type' },
  { id: 'eqp.tech.uv-dtf', parentId: 'eqp.family.transfer', name: 'UV DTF', kind: 'technology' },
  { id: 'eqp.type.uv-dtf', parentId: 'eqp.tech.uv-dtf', name: 'UV DTF', kind: 'type' },

  { id: 'eqp.family.offset', parentId: null, name: 'Offset', kind: 'family' },
  { id: 'eqp.tech.offset-sheetfed', parentId: 'eqp.family.offset', name: 'Offset Sheetfed', kind: 'technology' },
  { id: 'eqp.type.offset-sheet', parentId: 'eqp.tech.offset-sheetfed', name: 'Offset Sheet', kind: 'type' },
  { id: 'eqp.tech.offset-web', parentId: 'eqp.family.offset', name: 'Offset Web', kind: 'technology' },
  { id: 'eqp.type.offset-web', parentId: 'eqp.tech.offset-web', name: 'Offset Web', kind: 'type' },

  { id: 'eqp.family.plotting-cutting', parentId: null, name: 'Plottere și tăiere', kind: 'family' },
  { id: 'eqp.tech.vinyl-plotter', parentId: 'eqp.family.plotting-cutting', name: 'Plotter vinil', kind: 'technology' },
  { id: 'eqp.type.plotter-cutting', parentId: 'eqp.tech.vinyl-plotter', name: 'Plotter Cutting', kind: 'type' },
  { id: 'eqp.tech.flatbed-cutter', parentId: 'eqp.family.plotting-cutting', name: 'Tăiere flatbed', kind: 'technology' },
  { id: 'eqp.type.flatbed-cutter', parentId: 'eqp.tech.flatbed-cutter', name: 'Plotter / Cutter Flatbed', kind: 'type' },

  { id: 'eqp.family.laser-cutting', parentId: null, name: 'Laser', kind: 'family' },
  { id: 'eqp.tech.laser-co2', parentId: 'eqp.family.laser-cutting', name: 'Laser CO₂', kind: 'technology' },
  { id: 'eqp.type.laser-co2-cutting', parentId: 'eqp.tech.laser-co2', name: 'Laser CO₂ tăiere / gravare', kind: 'type' },
  { id: 'eqp.tech.laser-fiber', parentId: 'eqp.family.laser-cutting', name: 'Laser Fiber', kind: 'technology' },
  { id: 'eqp.type.laser-fiber-cutting', parentId: 'eqp.tech.laser-fiber', name: 'Laser Fiber tăiere / marcaj', kind: 'type' },
  { id: 'eqp.tech.laser-diode', parentId: 'eqp.family.laser-cutting', name: 'Laser Diodă', kind: 'technology' },
  { id: 'eqp.type.laser-diode-cutting', parentId: 'eqp.tech.laser-diode', name: 'Laser Diodă tăiere / gravare', kind: 'type' },

  { id: 'eqp.family.cnc', parentId: null, name: 'CNC', kind: 'family' },
  { id: 'eqp.tech.cnc-router', parentId: 'eqp.family.cnc', name: 'CNC Router', kind: 'technology' },
  { id: 'eqp.type.cnc-router', parentId: 'eqp.tech.cnc-router', name: 'CNC Router', kind: 'type' },

  { id: 'eqp.family.embroidery', parentId: null, name: 'Broderie', kind: 'family' },
  { id: 'eqp.tech.embroidery-machine', parentId: 'eqp.family.embroidery', name: 'Mașină de brodat', kind: 'technology' },
  { id: 'eqp.type.embroidery-machine', parentId: 'eqp.tech.embroidery-machine', name: 'Embroidery', kind: 'type' },

  { id: 'eqp.family.screen-printing', parentId: null, name: 'Serigrafie', kind: 'family' },
  { id: 'eqp.type.screen-printing', parentId: 'eqp.family.screen-printing', name: 'Serigrafie', kind: 'type' },

  { id: 'eqp.family.finishing', parentId: null, name: 'Finisare', kind: 'family', description: 'Echipamente fizice folosite pentru operațiuni de finisare.' },
  { id: 'eqp.type.finishing-cutting', parentId: 'eqp.family.finishing', name: 'Tăiere / Capsare', kind: 'type' },
  { id: 'eqp.type.finishing-lamination', parentId: 'eqp.family.finishing', name: 'Laminare', kind: 'type' },
  { id: 'eqp.type.finishing-binding', parentId: 'eqp.family.finishing', name: 'Legare / Băgăuire', kind: 'type' },
];

export const EQUIPMENT_TYPE_CATALOG_SOURCE: EquipmentCatalogSource = {
  nodes: EQUIPMENT_TYPE_CATALOG,
};

export function validateEquipmentTypeCatalog(nodes: readonly EquipmentCatalogNode[]): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const nodeById = new Map(nodes.map((node) => [node.id, node]));

  for (const node of nodes) {
    if (!node.id.trim()) errors.push('Există un node fără ID.');
    if (ids.has(node.id)) errors.push(`ID duplicat: ${node.id}`);
    ids.add(node.id);
  }

  for (const node of nodes) {
    if (node.parentId !== null && !nodeById.has(node.parentId)) {
      errors.push(`Părinte lipsă pentru ${node.id}: ${node.parentId}`);
    }

    const visited = new Set<string>();
    let current: EquipmentCatalogNode | undefined = node;
    while (current) {
      if (visited.has(current.id)) {
        errors.push(`Ciclu detectat la ${node.id}`);
        break;
      }
      visited.add(current.id);
      current = current.parentId ? nodeById.get(current.parentId) : undefined;
    }
  }

  return errors;
}

export function getEquipmentCatalogChildren(
  nodes: readonly EquipmentCatalogNode[],
  parentId: string | null
): EquipmentCatalogNode[] {
  return nodes.filter((node) => node.parentId === parentId);
}

export function flattenEquipmentCatalog(nodes: readonly EquipmentCatalogNode[]): EquipmentCatalogNode[] {
  return [...nodes];
}

export function filterEquipmentCatalog(
  nodes: readonly EquipmentCatalogNode[],
  query: string
): EquipmentCatalogNode[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...nodes];

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const includedIds = new Set<string>();

  for (const node of nodes) {
    const haystack = `${node.name} ${node.description ?? ''} ${(node.tags ?? []).join(' ')}`.toLowerCase();
    if (!haystack.includes(normalized)) continue;

    let current: EquipmentCatalogNode | undefined = node;
    while (current) {
      includedIds.add(current.id);
      current = current.parentId ? nodeById.get(current.parentId) : undefined;
    }
  }

  return nodes.filter((node) => includedIds.has(node.id));
}
