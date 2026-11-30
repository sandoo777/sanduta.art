import type { EquipmentType, Machine } from './types';
import type { EquipmentCatalogNode } from './catalog/equipmentTypeCatalog';

export type UnifiedViewMode = 'existing' | 'all' | 'admin';

export function getCatalogEnumForCode(code: string): EquipmentType | null {
  if (code.includes('digital-sheet-color')) return 'DIGITAL_COLOR';
  if (code.includes('digital-sheet-mono')) return 'DIGITAL_MONO';
  if (code.includes('uv-flatbed') || code.includes('uv-roll')) return 'UV';
  if (code.includes('sublimation') || code.includes('dtg')) return 'SUBLIMATION';
  if (code.includes('dtf')) return 'DTF';
  if (code.includes('offset')) return 'OFFSET';
  if (code.includes('embroidery')) return 'EMBROIDERY';
  if (code.includes('plotter') || code.includes('cutter') || code.includes('cnc') || code.includes('laser')) return 'PLOTTER_CUTTING';
  return null;
}

export function isConcreteEquipmentTypeNode(node: EquipmentCatalogNode): boolean {
  return node.kind === 'type' || node.id.includes('.type.');
}

export function getMachineCatalogTargets(machine: Machine): string[] {
  if (machine.equipmentTypeCatalogItem?.kind === 'EQUIPMENT_TYPE') {
    return [machine.equipmentTypeCatalogItem.code];
  }
  if (machine.equipmentTypeCatalogItemId === null) {
    return [];
  }
  const enumType = machine.equipmentType;
  if (enumType === 'DIGITAL_COLOR') return ['eqp.type.digital-sheet-color'];
  if (enumType === 'DIGITAL_MONO') return ['eqp.type.digital-sheet-mono'];
  if (enumType === 'UV') return ['eqp.type.uv-flatbed', 'eqp.type.uv-roll'];
  if (enumType === 'DTF') return ['eqp.type.dtf-roll'];
  if (enumType === 'SUBLIMATION') return ['eqp.type.sublimation-roll'];
  if (enumType === 'OFFSET') return ['eqp.type.offset-sheet', 'eqp.type.offset-web'];
  if (enumType === 'EMBROIDERY') return ['eqp.type.embroidery-machine'];
  if (enumType === 'PLOTTER_CUTTING') return ['eqp.type.plotter-cutting', 'eqp.type.flatbed-cutter', 'eqp.type.cnc-router', 'eqp.type.laser-co2-cutting', 'eqp.type.laser-fiber-cutting', 'eqp.type.laser-diode-cutting'];
  if (enumType === 'LARGE_FORMAT') return ['eqp.family.wide-format'];
  return [];
}

export function filterUnifiedCatalog(
  nodes: readonly EquipmentCatalogNode[],
  machines: readonly Machine[],
  query: string,
  activeOnlyBranches: boolean
): EquipmentCatalogNode[] {
  const normalized = query.trim().toLowerCase();
  const activeMachines = activeOnlyBranches ? machines.filter((machine) => machine.active) : [...machines];
  const relevantIds = new Set<string>();

  for (const machine of activeMachines) {
    for (const target of getMachineCatalogTargets(machine)) relevantIds.add(target);
  }

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const included = new Set<string>();
  for (const id of relevantIds) {
    let current = nodeById.get(id);
    while (current) {
      included.add(current.id);
      current = current.parentId ? nodeById.get(current.parentId) : undefined;
    }
  }

  if (!normalized) return nodes.filter((node) => included.has(node.id));
  const searched = new Set<string>();
  for (const node of nodes) {
    if (`${node.name} ${node.description ?? ''}`.toLowerCase().includes(normalized)) {
      let current: EquipmentCatalogNode | undefined = node;
      while (current) {
        searched.add(current.id);
        current = current.parentId ? nodeById.get(current.parentId) : undefined;
      }
    }
  }
  return nodes.filter((node) => included.has(node.id) && searched.has(node.id));
}
