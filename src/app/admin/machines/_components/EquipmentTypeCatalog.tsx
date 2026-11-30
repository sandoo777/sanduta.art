'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, MoreHorizontal, Plus, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import {
  EQUIPMENT_TYPE_CATALOG_SOURCE,
  filterEquipmentCatalog,
  getEquipmentCatalogChildren,
  type EquipmentCatalogNode,
  type EquipmentCatalogSource,
} from '@/modules/machines/catalog/equipmentTypeCatalog';

interface EquipmentTypeCatalogProps {
  source?: EquipmentCatalogSource;
  onRequestCreateMachine?: (node: EquipmentCatalogNode) => void;
}

function classifyEquipmentCatalogKind(code: string, parentId: string | null): EquipmentCatalogNode['kind'] {
  if (code.includes('.subcategory.') || code.includes('.category.')) return parentId ? 'category' : 'family';
  if (code.includes('.feeding.') || code.includes('.feeding') || code.includes('.support')) return 'feeding';
  if (code.includes('.tech.') || code.includes('.technology.')) return 'technology';
  if (code.includes('.type.') || code.includes('.type-')) return 'type';
  if (code.includes('.family.')) return 'family';
  return parentId ? 'type' : 'family';
}

const KIND_LABELS: Record<EquipmentCatalogNode['kind'], string> = {
  family: 'Familie',
  feeding: 'Alimentare / suport',
  technology: 'Tehnologie',
  capability: 'Capabilitate',
  category: 'Categorie',
  type: 'Tip echipament',
};

export function EquipmentTypeCatalog({ source = EQUIPMENT_TYPE_CATALOG_SOURCE, onRequestCreateMachine }: EquipmentTypeCatalogProps) {
  const [query, setQuery] = useState('');
  const [parentQuery, setParentQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(source.nodes.filter((node) => node.kind === 'family').map((node) => node.id))
  );
  const [persistentNodes, setPersistentNodes] = useState<EquipmentCatalogNode[] | null>(null);
  const [editingNode, setEditingNode] = useState<EquipmentCatalogNode | null>(null);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newParentId, setNewParentId] = useState('');
  const [newSortOrder, setNewSortOrder] = useState(0);
  const [newKind, setNewKind] = useState<'category' | 'subcategory' | 'type'>('subcategory');
  const [addDialogTitle, setAddDialogTitle] = useState('Adaugă tip echipament');
  const [lockKind, setLockKind] = useState(false);
  const [lockParent, setLockParent] = useState(false);
  const [showParentSelector, setShowParentSelector] = useState(false);
  const [createErrors, setCreateErrors] = useState<{ code?: string; name?: string; parentId?: string }>({});
  const [isAdding, setIsAdding] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editParentId, setEditParentId] = useState('');
  const [editParentQuery, setEditParentQuery] = useState('');
  const [editSortOrder, setEditSortOrder] = useState(0);
  const [editKind, setEditKind] = useState<'FAMILY' | 'GROUP' | 'EQUIPMENT_TYPE'>('GROUP');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [openAddChoiceId, setOpenAddChoiceId] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdding && !editingNode) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isAdding, editingNode]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/equipment-types', { credentials: 'include' })
      .then(async (response) => {
        if (response.status === 401) {
          setFeedback({ type: 'error', text: 'Autentificare necesară.' });
          return;
        }
        if (response.status === 403) {
          setFeedback({ type: 'error', text: 'Nu ai permisiunea necesară.' });
          return;
        }
        if (!response.ok) {
          setFeedback({ type: 'error', text: 'Catalogul nu a putut fi încărcat.' });
          return;
        }
        const payload = await response.json();
        if (!cancelled && Array.isArray(payload) && payload.length > 0) {
          const idToCode = new Map(payload.map((item: { id: string; code: string }) => [item.id, item.code]));
          setPersistentNodes(
            payload.map((item) => ({
              id: item.code,
              persistentId: item.id,
              code: item.code,
              parentId: item.parentId ? idToCode.get(item.parentId) ?? null : null,
              name: item.name,
              kind: classifyEquipmentCatalogKind(item.code, item.parentId),
              description: item.description ?? undefined,
              tags: [item.isActive ? 'activ' : 'arhivat'],
              sortOrder: item.sortOrder,
              persistentKind: item.kind ?? null,
            }))
          );
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const catalogNodes = persistentNodes ?? source.nodes;

  const visibleNodes = useMemo(() => {
    const searched = filterEquipmentCatalog(catalogNodes, query);
    if (statusFilter === 'all') return searched;

    const wantedArchived = statusFilter === 'archived';
    const matchingIds = new Set(
      searched
        .filter((node) => {
          const isArchived = node.tags?.includes('arhivat') ?? false;
          return wantedArchived ? isArchived : !isArchived;
        })
        .map((node) => node.id)
    );

    const nodeById = new Map(searched.map((node) => [node.id, node]));
    const included = new Set(matchingIds);
    matchingIds.forEach((id) => {
      let current = nodeById.get(id);
      while (current?.parentId) {
        included.add(current.parentId);
        current = nodeById.get(current.parentId);
      }
    });

    return searched.filter((node) => included.has(node.id));
  }, [catalogNodes, query, statusFilter]);

  const reloadPersistentNodes = async () => {
    const response = await fetch('/api/admin/equipment-types', { credentials: 'include' });
    if (response.status === 401) {
      setFeedback({ type: 'error', text: 'Autentificare necesară.' });
      return;
    }
    if (response.status === 403) {
      setFeedback({ type: 'error', text: 'Nu ai permisiunea necesară.' });
      return;
    }
    if (!response.ok) {
      setFeedback({ type: 'error', text: 'Catalogul nu a putut fi reîncărcat.' });
      return;
    }
    const payload = await response.json();
    if (Array.isArray(payload)) {
      const idToCode = new Map(payload.map((item: { id: string; code: string }) => [item.id, item.code]));
      setPersistentNodes(
        payload.map((item) => ({
          id: item.code,
          persistentId: item.id,
          code: item.code,
          parentId: item.parentId ? idToCode.get(item.parentId) ?? null : null,
          name: item.name,
          kind: classifyEquipmentCatalogKind(item.code, item.parentId),
          description: item.description ?? undefined,
          tags: [item.isActive ? 'activ' : 'arhivat'],
          sortOrder: item.sortOrder,
          persistentKind: item.kind ?? null,
        }))
      );
    }
  };

  const createNode = async () => {
    const nextErrors: { code?: string; name?: string; parentId?: string } = {};
    if (!newCode.trim()) nextErrors.code = 'Codul este obligatoriu.';
    if (!newName.trim()) nextErrors.name = 'Denumirea este obligatorie.';
    if (newKind !== 'category' && !newParentId) nextErrors.parentId = 'Alege un părinte pentru subcategorie sau tip.';
    if (newKind === 'type') {
      const parent = catalogNodes.find((node) => node.id === newParentId);
      if (!parent || parent.persistentKind !== 'GROUP') {
        nextErrors.parentId = 'Tipul echipamentului poate fi creat doar sub un GROUP.';
      }
    }
    if (newKind === 'subcategory') {
      const parent = catalogNodes.find((node) => node.id === newParentId);
      if (!parent || (parent.persistentKind !== 'FAMILY' && parent.persistentKind !== 'GROUP')) {
        nextErrors.parentId = 'Grupul poate fi creat doar sub FAMILY sau GROUP.';
      }
    }
    if (Object.keys(nextErrors).length > 0) {
      setCreateErrors(nextErrors);
      return;
    }

    setCreateErrors({});
    const response = await fetch('/api/admin/equipment-types', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: newCode,
        name: newName,
        description: newDescription || null,
        parentId: newParentId || null,
        sortOrder: newSortOrder,
        isActive: true,
        kind: newKind === 'category' ? 'FAMILY' : newKind === 'subcategory' ? 'GROUP' : 'EQUIPMENT_TYPE',
      }),
    });
    const payloadResponse = await response.json().catch(() => null);
    if (response.ok) {
      setFeedback({ type: 'success', text: 'Tipul a fost adăugat.' });
      setIsAdding(false);
      setNewCode('');
      setNewName('');
      setNewDescription('');
      setNewParentId('');
      setNewSortOrder(0);
      setShowParentSelector(false);
      setCreateErrors({});
      await reloadPersistentNodes();
    } else if (response.status === 401) {
      setFeedback({ type: 'error', text: 'Sesiune expirată sau neautentificată. Reconectați-vă.' });
    } else if (response.status === 403) {
      setFeedback({ type: 'error', text: 'Permisiunea insuficientă pentru adăugarea tipurilor.' });
    } else if (response.status === 409) {
      setFeedback({ type: 'error', text: payloadResponse?.error ?? 'Codul tipului există deja.' });
    } else {
      setFeedback({ type: 'error', text: payloadResponse?.error ?? 'Crearea tipului a eșuat.' });
    }
  };

  const updateNode = async (updates: Record<string, unknown>) => {
    if (!editingNode) return;
    const response = await fetch(
      `/api/admin/equipment-types/${encodeURIComponent(editingNode.persistentId ?? editingNode.id)}`,
      {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      }
    );
    const payloadResponse = await response.json().catch(() => null);
    if (response.ok) {
      setFeedback({ type: 'success', text: 'Tipul a fost actualizat.' });
      setEditingNode(null);
      await reloadPersistentNodes();
    } else if (response.status === 401) {
      setFeedback({ type: 'error', text: 'Nu aveți permisiunea de a modifica acest tip de echipament.' });
    } else {
      setFeedback({ type: 'error', text: getEquipmentTypeApiError(response.status, payloadResponse) });
    }
  };

  const archiveNode = async (node: EquipmentCatalogNode) => {
    const response = await fetch(
      `/api/admin/equipment-types/${encodeURIComponent(node.persistentId ?? node.id)}`,
      {
        method: 'DELETE',
        credentials: 'include',
      }
    );
    const payloadResponse = await response.json().catch(() => null);
    if (response.ok) {
      await reloadPersistentNodes();
      setFeedback({ type: 'success', text: 'Tipul a fost arhivat.' });
    } else if (response.status === 401) {
      setFeedback({ type: 'error', text: 'Nu aveți permisiunea de a șterge acest tip de echipament.' });
    } else {
      setFeedback({ type: 'error', text: getEquipmentTypeApiError(response.status, payloadResponse) });
    }
  };

  const reactivateNode = async (node: EquipmentCatalogNode) => {
    const response = await fetch(
      `/api/admin/equipment-types/${encodeURIComponent(node.persistentId ?? node.id)}`,
      {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: true, archivedAt: null }),
      }
    );
    const payloadResponse = await response.json().catch(() => null);
    if (response.ok) {
      setOpenMenuId(null);
      await reloadPersistentNodes();
      setFeedback({ type: 'success', text: 'Tipul a fost reactivat.' });
    } else {
      setFeedback({ type: 'error', text: getEquipmentTypeApiError(response.status, payloadResponse) });
    }
  };

  const toggleExpanded = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openAddModal = (options?: {
    parentNode?: EquipmentCatalogNode;
    kind?: 'category' | 'subcategory' | 'type';
    title?: string;
    lockParent?: boolean;
    lockKind?: boolean;
  }) => {
    const parentNode = options?.parentNode;
    const kind = options?.kind ?? 'subcategory';
    setIsAdding(true);
    setOpenAddChoiceId(null);
    setNewKind(kind);
    setNewParentId(parentNode?.id ?? '');
    setAddDialogTitle(options?.title ?? 'Adaugă tip echipament');
    setLockKind(options?.lockKind ?? false);
    setLockParent(options?.lockParent ?? false);
    setShowParentSelector(!(options?.lockParent ?? false) && kind !== 'category');
    setParentQuery('');
    setNewCode('');
    setNewName('');
    setNewDescription('');
    setNewSortOrder(0);
    setCreateErrors({});
  };

  const newKindLabel = newKind === 'category'
    ? 'FAMILY'
    : newKind === 'subcategory'
      ? 'GROUP'
      : 'EQUIPMENT_TYPE';

  const renderNode = (node: EquipmentCatalogNode, depth = 0) => {
    const children = getEquipmentCatalogChildren(visibleNodes, node.id);
    const isExpanded = query.trim().length > 0 || expanded.has(node.id);
    const hasChildren = children.length > 0;

    return (
      <div key={node.id}>
        <div
          className="flex items-start gap-2 rounded-lg px-3 py-2 hover:bg-gray-50"
          style={{ marginLeft: `${depth * 20}px` }}
        >
          {hasChildren ? (
            <button
              type="button"
              className="mt-0.5 rounded p-1 text-gray-500 hover:bg-gray-100"
              onClick={() => toggleExpanded(node.id)}
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? 'Restrânge' : 'Extinde'} ${node.name}`}
            >
              {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          ) : (
            <span className="mt-1 h-6 w-6" aria-hidden="true" />
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-gray-900">{node.name}</span>
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
                {KIND_LABELS[node.kind]}
              </span>
            </div>
            {node.tags && node.tags.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {node.tags.map((tag) => (
                  <span key={tag} className="rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600">
                    {tag}
                  </span>
                ))}
              </div>
            )}
            {node.persistentKind === null && (
              <span className="mt-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Clasificare necesară</span>
            )}

            {persistentNodes && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {node.persistentKind === 'FAMILY' && (
                  <button
                    type="button"
                    onClick={() => openAddModal({
                      parentNode: node,
                      kind: 'subcategory',
                      title: 'Adaugă grup',
                      lockParent: true,
                      lockKind: true,
                    })}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"
                  >
                    <Plus className="h-3.5 w-3.5" /> Adaugă grup
                  </button>
                )}

                {node.persistentKind === 'GROUP' && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setOpenAddChoiceId((current) => current === node.id ? null : node.id)}
                      aria-expanded={openAddChoiceId === node.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"
                    >
                      <Plus className="h-3.5 w-3.5" /> Adaugă
                    </button>
                    {openAddChoiceId === node.id && (
                      <div className="absolute left-0 top-8 z-20 min-w-44 rounded-lg border border-gray-200 bg-white p-1 shadow-lg">
                        <button
                          type="button"
                          onClick={() => openAddModal({
                            parentNode: node,
                            kind: 'subcategory',
                            title: 'Adaugă grup',
                            lockParent: true,
                            lockKind: true,
                          })}
                          className="block w-full rounded px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"
                        >
                          Grup
                        </button>
                        <button
                          type="button"
                          onClick={() => openAddModal({
                            parentNode: node,
                            kind: 'type',
                            title: 'Adaugă tip echipament',
                            lockParent: true,
                            lockKind: true,
                          })}
                          className="block w-full rounded px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"
                        >
                          Tip echipament
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {node.persistentKind === 'EQUIPMENT_TYPE' && (
                  <button
                    type="button"
                    onClick={() => onRequestCreateMachine?.(node)}
                    className="inline-flex items-center gap-1 rounded-lg border border-green-200 bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700 hover:bg-green-100"
                  >
                    <Plus className="h-3.5 w-3.5" /> Adaugă echipament
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex-shrink-0">
            {persistentNodes && (
              <div className="relative mt-2 flex justify-end">
                <button
                  type="button"
                  aria-label={`Acțiuni pentru ${node.name}`}
                  aria-expanded={openMenuId === node.id}
                  onClick={() => setOpenMenuId((current) => current === node.id ? null : node.id)}
                  className="rounded-lg border border-gray-200 p-1.5 text-gray-600 hover:bg-gray-100"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>

                {openMenuId === node.id && (
                  <div className="absolute right-0 top-9 z-20 w-44 rounded-lg border border-gray-200 bg-white p-1 shadow-lg">
                    <button type="button" onClick={() => {
                      setOpenMenuId(null);
                      setEditingNode(node);
                      setEditName(node.name);
                      setEditDescription(node.description ?? '');
                      setEditParentId(node.parentId ?? '');
                      setEditSortOrder(node.sortOrder ?? 0);
                      setEditKind(node.persistentKind === 'FAMILY' ? 'FAMILY' : node.persistentKind === 'EQUIPMENT_TYPE' ? 'EQUIPMENT_TYPE' : 'GROUP');
                    }} className="block w-full rounded px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50">Editează</button>
                    <button type="button" onClick={() => {
                      setOpenMenuId(null);
                      setEditingNode(node);
                      setEditName(node.name);
                      setEditDescription(node.description ?? '');
                      setEditParentId(node.parentId ?? '');
                      setEditSortOrder(node.sortOrder ?? 0);
                      setEditKind(node.persistentKind === 'FAMILY' ? 'FAMILY' : node.persistentKind === 'EQUIPMENT_TYPE' ? 'EQUIPMENT_TYPE' : 'GROUP');
                    }} className="block w-full rounded px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50">Mută / reordonează</button>
                    {(node.persistentKind === 'FAMILY' || node.persistentKind === 'GROUP') && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          openAddModal({
                            parentNode: node,
                            kind: node.persistentKind === 'FAMILY' ? 'subcategory' : 'type',
                            title: node.persistentKind === 'FAMILY' ? 'Adaugă grup' : 'Adaugă tip echipament',
                            lockParent: true,
                            lockKind: true,
                          });
                        }}
                        className="block w-full rounded px-3 py-2 text-left text-sm text-blue-700 hover:bg-blue-50"
                      >
                        {node.persistentKind === 'FAMILY' ? 'Adaugă grup' : 'Adaugă tip echipament'}
                      </button>
                    )}
                    {node.persistentKind === 'EQUIPMENT_TYPE' && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          onRequestCreateMachine?.(node);
                        }}
                        className="block w-full rounded px-3 py-2 text-left text-sm text-blue-700 hover:bg-blue-50"
                      >
                        Adaugă echipament
                      </button>
                    )}
                    {node.tags?.includes('arhivat') ? (
                      <button type="button" onClick={() => void reactivateNode(node)} className="block w-full rounded px-3 py-2 text-left text-sm text-green-700 hover:bg-green-50">Reactivează</button>
                    ) : (
                      <button type="button" onClick={() => {
                        setOpenMenuId(null);
                        void archiveNode(node);
                      }} className="block w-full rounded px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50">Arhivează</button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div>{children.map((child) => renderNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  const roots = getEquipmentCatalogChildren(visibleNodes, null);

  return (
    <section className="space-y-4" aria-label="Biblioteca tipurilor de echipamente">
      {feedback && (
        <div className={`rounded-lg border px-4 py-3 text-sm ${feedback.type === 'success' ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`}>
          {feedback.text}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Administrare arbore</h2>
          <p className="mt-1 text-sm text-gray-600">Familie, grupuri și tipuri echipamente.</p>
        </div>
        <div className="w-full sm:w-80">
          <Input
            id="equipment-type-search"
            label="Caută tip"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Laser, UV, DTF, CNC..."
            leftIcon={<Search className="h-4 w-4" />}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white p-3">
        <span className="mr-1 text-sm font-medium text-gray-700">Stare:</span>
        {([
          ['active', 'Active'],
          ['archived', 'Arhivate'],
          ['all', 'Toate'],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={statusFilter === value}
            onClick={() => setStatusFilter(value)}
            className={`rounded-lg px-3 py-2 text-sm ${statusFilter === value ? 'bg-gray-900 text-white' : 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}`}
          >
            {label}
          </button>
        ))}
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" onClick={() => {
            if (isAdding) {
              setIsAdding(false);
              setCreateErrors({});
            } else {
              openAddModal({
                kind: 'category',
                title: 'Adaugă familie',
                lockParent: true,
                lockKind: true,
              });
            }
          }} className="rounded-lg bg-blue-600 px-3 py-2 text-sm text-white">
            {isAdding ? 'Închide formularul' : '+ Adaugă familie'}
          </button>
          <button type="button" onClick={() => void reloadPersistentNodes()} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700">Reîncarcă</button>
        </div>
      </div>

      {editingNode && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Editează tip echipament">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white px-5 py-4">
              <div>
                <h3 className="text-lg font-semibold text-gray-900">Editează tip echipament</h3>
                {editParentId && <p className="text-xs text-gray-500">Cale: {getNodePath(catalogNodes, editParentId)}</p>}
              </div>
              <button type="button" onClick={() => setEditingNode(null)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Închide"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-1 gap-4 p-5 lg:grid-cols-3">
              <div className="space-y-3">
                <Input label="Cod stabil (read-only)" value={editingNode.code ?? editingNode.id} readOnly />
                <Input label="Denumire" value={editName} onChange={(event) => setEditName(event.target.value)} />
                <Input label="Descriere" value={editDescription} onChange={(event) => setEditDescription(event.target.value)} />
              </div>
              <HierarchicalParentSelector
                nodes={catalogNodes}
                query={editParentQuery}
                onQueryChange={setEditParentQuery}
                selectedId={editParentId}
                onSelect={setEditParentId}
                excludedIds={getNodeDescendantIds(catalogNodes, editingNode.id)}
                allowRoot={editingNode.kind === 'family' || editingNode.kind === 'category'}
                rootLabel="Rădăcină"
              />
              <div className="space-y-3">
                <label className="block text-sm font-medium text-gray-700">Clasificare
                  <select aria-label="Clasificare nod" value={editKind} onChange={(event) => setEditKind(event.target.value as 'FAMILY' | 'GROUP' | 'EQUIPMENT_TYPE')} className="mt-2 h-11 w-full rounded-lg border border-gray-300 px-3">
                    <option value="FAMILY">FAMILY</option>
                    <option value="GROUP">GROUP</option>
                    <option value="EQUIPMENT_TYPE">EQUIPMENT_TYPE</option>
                  </select>
                </label>
                <Input label="Ordine" type="number" min="0" value={editSortOrder} onChange={(event) => setEditSortOrder(Number(event.target.value) || 0)} />
              </div>
            </div>
            <div className="sticky bottom-0 flex justify-end gap-2 border-t border-gray-200 bg-white px-5 py-4">
              <button type="button" onClick={() => setEditingNode(null)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700">Anulează</button>
              <button type="button" onClick={() => void updateNode({ name: editName, description: editDescription || null, parentId: editParentId || null, kind: editKind, sortOrder: editSortOrder })} className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white">Salvează</button>
            </div>
          </div>
        </div>
      )}

      {isAdding && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Adaugă tip echipament">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white px-5 py-4">
              <h3 className="text-lg font-semibold text-gray-900">{addDialogTitle}</h3>
              <button type="button" onClick={() => setIsAdding(false)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Închide"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <span className="block text-sm font-medium text-gray-700">Tip element</span>
                  {lockKind ? (
                    <div className="mt-2 inline-flex items-center rounded-full bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700">{newKindLabel}</div>
                  ) : (
                    <select aria-label="Tip element nou" value={newKind} onChange={(event) => {
                      const kind = event.target.value as 'category' | 'subcategory' | 'type';
                      setNewKind(kind);
                      if (kind === 'category') setNewParentId('');
                      setCreateErrors((current) => ({ ...current, parentId: undefined }));
                    }} className="mt-2 h-11 w-full rounded-lg border border-gray-300 px-3">
                      <option value="category">FAMILY (Categorie principală)</option>
                      <option value="subcategory">GROUP (Subcategorie)</option>
                      <option value="type">EQUIPMENT_TYPE (Tip echipament)</option>
                    </select>
                  )}
                </div>
                <Input label="Ordine" type="number" min="0" value={newSortOrder} onChange={(event) => setNewSortOrder(Number(event.target.value) || 0)} />
                <div>
                  <Input label="Cod stabil" value={newCode} onChange={(event) => {
                    setNewCode(event.target.value);
                    if (createErrors.code) setCreateErrors((current) => ({ ...current, code: undefined }));
                  }} placeholder="eqp.category.custom sau eqp.type.custom" />
                  {createErrors.code && <p className="mt-1 text-xs text-red-600">{createErrors.code}</p>}
                </div>
                <div>
                  <Input label="Denumire" value={newName} onChange={(event) => {
                    setNewName(event.target.value);
                    if (createErrors.name) setCreateErrors((current) => ({ ...current, name: undefined }));
                  }} />
                  {createErrors.name && <p className="mt-1 text-xs text-red-600">{createErrors.name}</p>}
                </div>
                <div className="md:col-span-2">
                  <Input label="Descriere" value={newDescription} onChange={(event) => setNewDescription(event.target.value)} />
                </div>
              </div>

              {newKind === 'category' ? (
                <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
                  Familia principală se va crea la rădăcină.
                </div>
              ) : (
                <div className="rounded-lg border border-gray-200 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-gray-900">Părinte în arbore</h4>
                    {newParentId && <span className="text-xs text-gray-600">Cale: {getNodePath(catalogNodes, newParentId)}</span>}
                  </div>
                  {lockParent && !showParentSelector ? (
                    <div className="space-y-2">
                      <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
                        {newParentId ? getNodePath(catalogNodes, newParentId) : 'Părinte lipsă'}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowParentSelector(true)}
                        className="rounded border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
                      >
                        Schimbă părintele
                      </button>
                    </div>
                  ) : (
                    <HierarchicalParentSelector
                      nodes={catalogNodes}
                      query={parentQuery}
                      onQueryChange={setParentQuery}
                      selectedId={newParentId}
                      onSelect={(id) => {
                        setNewParentId(id);
                        if (createErrors.parentId) setCreateErrors((current) => ({ ...current, parentId: undefined }));
                      }}
                      allowRoot={false}
                      rootLabel="Rădăcină"
                    />
                  )}
                  {createErrors.parentId && <p className="mt-2 text-xs text-red-600">{createErrors.parentId}</p>}
                </div>
              )}
            </div>
            <div className="sticky bottom-0 flex justify-end gap-2 border-t border-gray-200 bg-white px-5 py-4">
              <button type="button" onClick={() => setIsAdding(false)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700">Anulează</button>
              <button type="button" onClick={() => void createNode()} className="rounded-lg bg-green-600 px-4 py-2 text-sm text-white">Salvează elementul</button>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-gray-200 bg-white p-3">
        {roots.length > 0 ? (
          roots.map((root) => renderNode(root))
        ) : (
          <p className="py-10 text-center text-sm text-gray-500">Nu există tipuri care să corespundă căutării.</p>
        )}
      </div>
    </section>
  );
}

export function getEquipmentTypeApiError(status: number, payload?: { error?: string } | null): string {
  if (status === 401) return 'Sesiune expirată sau neautentificată. Reconectați-vă.';
  if (status === 403) return 'Permisiunea insuficientă pentru adăugarea tipurilor.';
  if (status === 409) return payload?.error ?? 'Codul tipului există deja.';
  return payload?.error ?? 'Operațiunea a eșuat.';
}

export type EquipmentTypeStatusFilter = 'active' | 'archived' | 'all';

export function filterEquipmentCatalogByStatus(
  nodes: readonly EquipmentCatalogNode[],
  statusFilter: EquipmentTypeStatusFilter
): EquipmentCatalogNode[] {
  if (statusFilter === 'all') return [...nodes];
  const wantedArchived = statusFilter === 'archived';
  return nodes.filter((node) => wantedArchived
    ? node.tags?.includes('arhivat') === true
    : node.tags?.includes('arhivat') !== true);
}

function getNodeDescendantIds(nodes: readonly EquipmentCatalogNode[], nodeId: string): Set<string> {
  const descendants = new Set<string>([nodeId]);
  const visit = (parentId: string) => {
    for (const node of nodes) {
      if (node.parentId === parentId && !descendants.has(node.id)) {
        descendants.add(node.id);
        visit(node.id);
      }
    }
  };
  visit(nodeId);
  return descendants;
}

function getNodePath(nodes: readonly EquipmentCatalogNode[], nodeId: string): string {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const names: string[] = [];
  let current = byId.get(nodeId);
  while (current) {
    names.unshift(current.name);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return names.join(' / ');
}

interface HierarchicalParentSelectorProps {
  nodes: readonly EquipmentCatalogNode[];
  query: string;
  onQueryChange: (query: string) => void;
  selectedId: string;
  onSelect: (id: string) => void;
  excludedIds?: Set<string>;
  allowRoot: boolean;
  rootLabel: string;
}

function HierarchicalParentSelector({ nodes, query, onQueryChange, selectedId, onSelect, excludedIds = new Set(), allowRoot, rootLabel }: HierarchicalParentSelectorProps) {
  const normalized = query.trim().toLowerCase();
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const matching = normalized
    ? nodes.filter((node) => `${node.name} ${getNodePath(nodes, node.id)}`.toLowerCase().includes(normalized))
    : nodes;
  const included = new Set(matching.map((node) => node.id));
  for (const node of matching) {
    let current = node;
    while (current.parentId) {
      included.add(current.parentId);
      current = nodeById.get(current.parentId) ?? current;
      if (!nodeById.has(current.id)) break;
    }
  }
  const renderLevel = (parentId: string | null, depth: number): JSX.Element[] =>
    nodes
      .filter((node) => node.parentId === parentId && included.has(node.id) && !excludedIds.has(node.id))
      .map((node) => (
        <div key={node.id}>
          <button
            type="button"
            aria-label={`Alege părinte ${getNodePath(nodes, node.id)}`}
            aria-pressed={selectedId === node.id}
            onClick={() => onSelect(node.id)}
            className={`flex w-full items-start rounded px-2 py-1.5 text-left text-sm ${selectedId === node.id ? 'bg-blue-50 text-blue-700' : 'text-gray-700 hover:bg-gray-50'}`}
            style={{ paddingLeft: `${8 + depth * 18}px` }}
          >
            <span className="min-w-0">{getNodePath(nodes, node.id)}</span>
          </button>
          {renderLevel(node.id, depth + 1)}
        </div>
      ));

  return (
    <div>
      <Input label="Caută părinte" value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Caută în arbore" />
      <div className="mt-2 max-h-48 overflow-auto rounded-lg border border-gray-200 bg-white p-1">
        {allowRoot && (
          <button type="button" aria-label="Alege Rădăcină" aria-pressed={!selectedId} onClick={() => onSelect('')} className={`block w-full rounded px-3 py-2 text-left text-sm ${!selectedId ? 'bg-blue-50 text-blue-700' : 'text-gray-700 hover:bg-gray-50'}`}>
            Rădăcină
          </button>
        )}
        {renderLevel(null, 0)}
      </div>
    </div>
  );
}
