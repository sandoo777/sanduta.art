'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ChevronDown, ChevronRight, Plus, Search } from 'lucide-react';
import { LoadingState } from '@/components/ui/LoadingState';
import { MachineCard } from './_components/MachineCard';
import { MachineForm } from './_components/MachineForm';
import { EquipmentTypeCatalog } from './_components/EquipmentTypeCatalog';
import { useMachines } from '@/modules/machines/useMachines';
import type { Machine, EquipmentType } from '@/modules/machines/types';
import { MACHINE_TYPES, MACHINE_STATUS_CONFIG } from '@/modules/machines/types';
import type { EquipmentCatalogNode } from '@/modules/machines/catalog/equipmentTypeCatalog';
import {
  getCatalogEnumForCode,
  getMachineCatalogTargets,
  isConcreteEquipmentTypeNode,
  type UnifiedViewMode,
} from '@/modules/machines/unifiedEquipmentTree';

interface CatalogPayloadItem {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  kind?: 'FAMILY' | 'GROUP' | 'EQUIPMENT_TYPE' | null;
  parentId?: string | null;
  sortOrder: number;
  isActive: boolean;
}

function classifyCodeKind(code: string, parentId: string | null): EquipmentCatalogNode['kind'] {
  if (code.includes('.subcategory.') || code.includes('.category.')) return parentId ? 'category' : 'family';
  if (code.includes('.feeding.') || code.includes('.support')) return 'feeding';
  if (code.includes('.tech.') || code.includes('.technology')) return 'technology';
  if (code.includes('.type.') || code.includes('.category')) return 'type';
  if (code.includes('.family.')) return 'family';
  return parentId ? 'type' : 'family';
}

export default function MachinesPage() {
  const searchParams = useSearchParams();
  const { getMachines, getMachineById, createMachine, updateMachine, deleteMachine } = useMachines();
  const [machines, setMachines] = useState<Machine[]>([]);
  const [catalogNodes, setCatalogNodes] = useState<EquipmentCatalogNode[]>([]);
  const [mode, setMode] = useState<UnifiedViewMode>(searchParams.get('mode') === 'admin' ? 'admin' : 'existing');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingMachine, setEditingMachine] = useState<Machine | undefined>();
  const [preselectedType, setPreselectedType] = useState<EquipmentType | undefined>();
  const [preselectedNameType, setPreselectedNameType] = useState<string | undefined>();
  const [preselectedCatalogItemId, setPreselectedCatalogItemId] = useState<string | undefined>();
  const getMachinesRef = useRef(getMachines);
  getMachinesRef.current = getMachines;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      getMachinesRef.current(),
      fetch('/api/admin/equipment-types', { credentials: 'include' }).then(async (response) => {
        if (!response.ok) throw new Error('Nu am putut încărca arborele echipamentelor.');
        return response.json() as Promise<CatalogPayloadItem[]>;
      }),
    ])
      .then(([machineRows, payload]) => {
        if (cancelled) return;
        setMachines(machineRows);
        const idToCode = new Map(payload.map((item) => [item.id, item.code]));
        const nodes = payload.map((item): EquipmentCatalogNode => ({
          id: item.code,
          persistentId: item.id,
          code: item.code,
          parentId: item.parentId ? idToCode.get(item.parentId) ?? null : null,
          name: item.name,
          kind: classifyCodeKind(item.code, item.parentId ?? null),
          persistentKind: item.kind ?? null,
          description: item.description ?? undefined,
          tags: [item.isActive ? 'activ' : 'arhivat'],
          sortOrder: item.sortOrder,
        }));
        setCatalogNodes(nodes);

        const byId = new Map(nodes.map((node) => [node.id, node]));
        const initialExpanded = new Set(nodes.filter((node) => node.parentId === null).map((node) => node.id));

        // In operational mode, pre-open ancestors for active machines so cards are visible immediately.
        for (const machine of machineRows.filter((item) => item.active)) {
          for (const target of getMachineCatalogTargets(machine)) {
            let current = byId.get(target);
            while (current?.parentId) {
              initialExpanded.add(current.parentId);
              current = byId.get(current.parentId);
            }
          }
        }

        setExpanded(initialExpanded);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Eroare la încărcarea echipamentelor.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  const nodeById = useMemo(() => new Map(catalogNodes.map((node) => [node.id, node])), [catalogNodes]);

  useEffect(() => {
    if (mode !== 'all') return;
    setExpanded((current) => {
      const next = new Set(current);
      for (const node of catalogNodes) {
        if (node.parentId === null) next.add(node.id);
      }

      for (const machine of machines) {
        for (const target of getMachineCatalogTargets(machine)) {
          let cursor = nodeById.get(target);
          while (cursor?.parentId) {
            next.add(cursor.parentId);
            cursor = nodeById.get(cursor.parentId);
          }
        }
      }

      return next;
    });
  }, [catalogNodes, machines, mode, nodeById]);

  const visibleNodes = useMemo(() => {
    if (mode === 'all') {
      if (!query.trim()) return catalogNodes;
      const normalized = query.toLowerCase().trim();
      const included = new Set<string>();

      for (const machine of machines) {
        if (`${machine.name} ${machine.type} ${machine.status}`.toLowerCase().includes(normalized)) {
          for (const target of getMachineCatalogTargets(machine)) {
            let current = nodeById.get(target);
            while (current) {
              included.add(current.id);
              current = current.parentId ? nodeById.get(current.parentId) : undefined;
            }
          }
        }
      }

      for (const node of catalogNodes) {
        if (`${node.name} ${node.description ?? ''}`.toLowerCase().includes(normalized)) {
          let current: EquipmentCatalogNode | undefined = node;
          while (current) {
            included.add(current.id);
            current = current.parentId ? nodeById.get(current.parentId) : undefined;
          }
        }
      }
      return catalogNodes.filter((node) => included.has(node.id));
    }

    const normalized = query.toLowerCase().trim();
    const activeMachines = machines.filter((machine) => machine.active);
    const relevantIds = new Set<string>();
    for (const machine of activeMachines) {
      if (query.trim()) {
        if (!`${machine.name} ${machine.type} ${machine.status}`.toLowerCase().includes(normalized)) continue;
      }
      for (const target of getMachineCatalogTargets(machine)) relevantIds.add(target);
    }

    const included = new Set<string>();
    for (const id of relevantIds) {
      let current = nodeById.get(id);
      while (current) {
        included.add(current.id);
        current = current.parentId ? nodeById.get(current.parentId) : undefined;
      }
    }

    if (query.trim() && relevantIds.size === 0) {
      const normalized = query.toLowerCase().trim();
      for (const node of catalogNodes) {
        if (`${node.name} ${node.description ?? ''}`.toLowerCase().includes(normalized)) {
          let current: EquipmentCatalogNode | undefined = node;
          while (current) {
            included.add(current.id);
            current = current.parentId ? nodeById.get(current.parentId) : undefined;
          }
        }
      }
    }

    return catalogNodes.filter((node) => included.has(node.id));
  }, [catalogNodes, machines, mode, nodeById, query]);

  const machinesByTarget = useMemo(() => {
    const grouped = new Map<string, Machine[]>();
    for (const machine of machines) {
      if (mode === 'existing' && !machine.active) continue;
      const targets = getMachineCatalogTargets(machine);
      if (targets.length === 0) {
        grouped.set('__unclassified__', [...(grouped.get('__unclassified__') ?? []), machine]);
      } else {
        for (const target of targets) grouped.set(target, [...(grouped.get(target) ?? []), machine]);
      }
    }
    return grouped;
  }, [machines, mode]);

  const unclassified = (machinesByTarget.get('__unclassified__') ?? []).filter((machine) => {
    if (mode === 'existing' && !machine.active) return false;
    if (!query.trim()) return true;
    const normalized = query.toLowerCase().trim();
    return `${machine.name} ${machine.type} ${machine.status}`.toLowerCase().includes(normalized);
  });

  const openCreate = (node?: EquipmentCatalogNode) => {
    if (node) {
      const enumType = getCatalogEnumForCode(node.code ?? node.id);
      setPreselectedType(enumType ?? undefined);
      setPreselectedNameType(enumType ? MACHINE_TYPES.find((item) => item.equipmentType === enumType)?.value : undefined);
      setPreselectedCatalogItemId(node.persistentId ?? node.id);
    } else {
      setPreselectedType(undefined);
      setPreselectedNameType(undefined);
      setPreselectedCatalogItemId(undefined);
    }
    setEditingMachine(undefined);
    setShowForm(true);
  };

  const openEdit = async (machine: Machine) => {
    try {
      setEditingMachine(await getMachineById(machine.id));
    } catch {
      setEditingMachine(machine);
    }
    setShowForm(true);
  };

  const handleCreate = async (data: Parameters<typeof createMachine>[0]) => {
    await createMachine(data);
    setShowForm(false);
    setEditingMachine(undefined);
    const refreshed = await getMachinesRef.current();
    setMachines(refreshed);
  };

  const handleUpdate = async (data: Parameters<typeof updateMachine>[1]) => {
    if (!editingMachine) return;
    await updateMachine(editingMachine.id, data);
    setShowForm(false);
    setEditingMachine(undefined);
    const refreshed = await getMachinesRef.current();
    setMachines(refreshed);
  };

  const handleDelete = async (id: string) => {
    await deleteMachine(id);
    const refreshed = await getMachinesRef.current();
    setMachines(refreshed);
  };

  const toggleExpanded = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNode = (node: EquipmentCatalogNode, depth = 0) => {
    const children = visibleNodes.filter((candidate) => candidate.parentId === node.id);
    const isSearchOpen = query.trim().length > 0;
    const isExpanded = isSearchOpen || expanded.has(node.id);
    const nodeMachines = machinesByTarget.get(node.id) ?? [];
    const isArchived = node.tags?.includes('arhivat') === true;
    const canAddMachine = !isArchived && (
      node.persistentKind === 'EQUIPMENT_TYPE' ||
      (isConcreteEquipmentTypeNode(node) && getCatalogEnumForCode(node.code ?? node.id) !== null)
    );

    return (
      <div key={node.id}>
        <div className="flex items-start gap-2 rounded-lg px-3 py-2 hover:bg-gray-50" style={{ marginLeft: `${depth * 20}px` }}>
          {children.length > 0 ? (
            <button type="button" className="mt-0.5 rounded p-1 text-gray-500 hover:bg-gray-100" onClick={() => toggleExpanded(node.id)} aria-label={`${isExpanded ? 'Restrânge' : 'Extinde'} ${node.name}`}>
              {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          ) : <span className="mt-1 h-6 w-6" />}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-gray-900">{node.name}</span>
              {node.tags?.includes('arhivat') && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">Arhivat</span>}
            </div>
            {mode !== 'admin' && nodeMachines.map((machine) => (
              <MachineCard
                key={machine.id}
                compact
                machine={machine}
                onEdit={(item) => void openEdit(item)}
                onDetails={(item) => void openEdit(item)}
                onDelete={(id) => void handleDelete(id)}
              />
            ))}
            {canAddMachine && mode !== 'admin' && (
              <button type="button" onClick={() => openCreate(node)} className="mt-2 flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100">
                <Plus className="h-3 w-3" /> Adaugă echipament
              </button>
            )}
          </div>
        </div>
        {isExpanded && children.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  const roots = visibleNodes.filter((node) => node.parentId === null || !visibleNodes.some((candidate) => candidate.id === node.parentId));

  if (loading) return <LoadingState text="Se încarcă arborele echipamentelor..." />;

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Echipamente</h1>
          <p className="mt-1 text-gray-600">Arbore echipamente și utilaje fizice asociate</p>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <div className="flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-3 lg:flex-row lg:items-center">
        <div className="flex flex-wrap gap-2">
          {([
            ['existing', 'Utilaje existente'],
            ['all', 'Toate tipurile'],
            ['admin', 'Administrare arbore'],
          ] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)} className={`rounded-lg px-3 py-2 text-sm ${mode === value ? 'bg-gray-900 text-white' : 'border border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
              {label}
            </button>
          ))}
        </div>
        {mode !== 'admin' && (
          <div className="relative min-w-64 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Caută tip sau utilaj..." className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm" />
          </div>
        )}
      </div>

      {mode === 'admin' ? (
        <EquipmentTypeCatalog onRequestCreateMachine={(node) => openCreate(node)} />
      ) : (
        <div className="rounded-lg border border-gray-200 bg-white p-3">
          {roots.length > 0 ? roots.map((root) => renderNode(root)) : (
            <p className="py-12 text-center text-sm text-gray-500">Nu există echipamente sau ramuri care să corespundă filtrului.</p>
          )}
          {mode === 'existing' && unclassified.length > 0 && (
            <div className="mt-3 border-t border-gray-200 pt-3" style={{ marginLeft: '0' }}>
              <div className="px-3 py-2 font-semibold text-gray-900">Neclasificate</div>
              {unclassified.map((machine) => (
                <div key={machine.id} className="mx-3">
                  <MachineCard
                    compact
                    machine={machine}
                    onEdit={(item) => void openEdit(item)}
                    onDetails={(item) => void openEdit(item)}
                    onDelete={(id) => void handleDelete(id)}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showForm && (
        <MachineForm
          machine={editingMachine}
          initialType={preselectedNameType}
          initialEquipmentType={preselectedType}
          initialEquipmentTypeCatalogItemId={preselectedCatalogItemId}
          onSubmit={editingMachine ? handleUpdate : handleCreate}
          onClose={() => { setShowForm(false); setEditingMachine(undefined); }}
        />
      )
      }
    </div>
  );
}
