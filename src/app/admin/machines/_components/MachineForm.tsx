'use client';

import { useEffect, useMemo, useState } from 'react';
import { Info, X } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { MaterialCompatibilitySelector } from '../../finishing/_components/MaterialCompatibilitySelector';
import { PrintMethodCompatibilitySelector } from '../../finishing/_components/PrintMethodCompatibilitySelector';
import { EquipmentConsumables } from './EquipmentConsumables';
import type { Machine } from '@/modules/machines/types';
import { MACHINE_TYPES, MACHINE_STATUS_CONFIG, EQUIPMENT_TYPE_CONFIG } from '@/modules/machines/types';
import { machineFormSchema, type MachineFormInput, type MachineFormData } from '@/lib/validations/admin';
import { useSettings } from '@/modules/settings/useSettings';
import { Form } from '@/components/ui/Form';
import { FormField } from '@/components/ui/FormField';
import { FormLabel } from '@/components/ui/FormLabel';
import { FormMessage } from '@/components/ui/FormMessage';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';

interface MachineFormProps {
  machine?: Machine;
  onSubmit: (data: MachineFormData) => Promise<void>;
  onClose: () => void;
  initialType?: string;
  initialEquipmentType?: import('@/modules/machines/types').EquipmentType;
  initialEquipmentTypeCatalogItemId?: string;
}

type FormTab = 'GENERAL' | 'COMPATIBILITIES' | 'TECHNICAL' | 'CONSUMABLES' | 'MAINTENANCE';

type SpeedProfileRow = { minWeight: number; maxWeight: number; speedPpm: number };
type MaintenanceRow = { name: string; cost: number; expectedLifetimePages: number };
type MaterialOption = { id: string; name: string; purchasePrice: number | null };
type CatalogTypeOption = {
  id: string;
  code: string;
  name: string;
  kind: 'FAMILY' | 'GROUP' | 'EQUIPMENT_TYPE';
  parentId?: string | null;
  isActive: boolean;
};

function parseNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeSpeedProfiles(value: unknown): SpeedProfileRow[] {
  if (!Array.isArray(value)) {
    return [
      { minWeight: 0, maxWeight: 120, speedPpm: 80 },
      { minWeight: 121, maxWeight: 200, speedPpm: 60 },
      { minWeight: 201, maxWeight: 300, speedPpm: 40 },
    ];
  }

  const rows = value
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      return {
        minWeight: Math.max(0, Math.round(parseNumber(row.minWeight))),
        maxWeight: Math.max(0, Math.round(parseNumber(row.maxWeight))),
        speedPpm: Math.max(0, Math.round(parseNumber(row.speedPpm))),
      };
    })
    .filter((entry): entry is SpeedProfileRow => entry !== null);

  return rows.length > 0 ? rows : [{ minWeight: 0, maxWeight: 120, speedPpm: 80 }];
}

function normalizeMaintenanceRows(value: unknown): MaintenanceRow[] {
  if (!Array.isArray(value) || value.length === 0) {
    return [{ name: '', cost: 0, expectedLifetimePages: 1 }];
  }

  return value
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      return {
        name: String(row.name ?? ''),
        cost: Math.max(0, parseNumber(row.cost)),
        expectedLifetimePages: Math.max(1, Math.round(parseNumber(row.expectedLifetimePages, 1))),
      };
    })
    .filter((entry): entry is MaintenanceRow => entry !== null);
}

function normalizeMaterialsPayload(payload: unknown): MaterialOption[] {
  const rows = Array.isArray(payload)
    ? payload
    : (payload && typeof payload === 'object' && Array.isArray((payload as { items?: unknown[] }).items)
      ? (payload as { items: unknown[] }).items
      : []);

  return rows
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const row = entry as Record<string, unknown>;
      const id = String(row.id ?? '').trim();
      const name = String(row.name ?? '').trim();
      if (!id || !name) return null;

      const purchasePriceRaw = row.purchasePrice;
      const purchasePrice = purchasePriceRaw === null || purchasePriceRaw === undefined || purchasePriceRaw === ''
        ? null
        : parseNumber(purchasePriceRaw);

      return { id, name, purchasePrice };
    })
    .filter((entry): entry is MaterialOption => entry !== null);
}

function NumericField({ name, label, placeholder, step = '0.01', min = '0', suffix, tooltip }: {
  name: string; label: string; placeholder?: string; step?: string; min?: string; suffix?: string; tooltip?: string;
}) {
  return (
    <FormField
      name={name}
      render={({ field }) => (
        <div>
          <FormLabel>
            <span className="inline-flex items-center gap-1.5">
              <span>{label}</span>
              {suffix && <span className="text-xs text-gray-400">({suffix})</span>}
              {tooltip && (
                <span
                  title={tooltip}
                  aria-label={tooltip}
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-gray-100 text-gray-500 cursor-help"
                >
                  <Info className="h-3 w-3" />
                </span>
              )}
            </span>
          </FormLabel>
          <Input
            type="number"
            step={step}
            min={min}
            placeholder={placeholder ?? '0.00'}
            title={tooltip}
            {...field}
            value={field.value ?? ''}
            onChange={(e) => field.onChange(e.target.value !== '' ? parseFloat(e.target.value) : null)}
          />
          <FormMessage />
        </div>
      )}
    />
  );
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-gray-200 pb-3">
      <div>
        <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-900">{title}</h3>
        <p className="mt-1 text-sm text-gray-500">{description}</p>
      </div>
    </div>
  );
}

export function MachineForm({ machine, onSubmit, onClose, initialType, initialEquipmentType, initialEquipmentTypeCatalogItemId }: MachineFormProps) {
  const [activeTab, setActiveTab] = useState<FormTab>('GENERAL');
  const [electricityCostPerKwh, setElectricityCostPerKwh] = useState(2.4);
  const [operatorCostFromSettings, setOperatorCostFromSettings] = useState(20);
  const [speedProfiles, setSpeedProfiles] = useState<SpeedProfileRow[]>(() => {
    const machineRecord = machine as unknown as Record<string, unknown> | undefined;
    return normalizeSpeedProfiles(machineRecord?.speedProfiles);
  });
  const [maintenanceRows, setMaintenanceRows] = useState<MaintenanceRow[]>(() => {
    const machineRecord = machine as unknown as Record<string, unknown> | undefined;
    return normalizeMaintenanceRows(machineRecord?.maintenanceComponents);
  });
  const [materials, setMaterials] = useState<MaterialOption[]>([]);
  const [selectedMaterialByRow, setSelectedMaterialByRow] = useState<Record<number, MaterialOption | null>>({});
  const [pickerRowIndex, setPickerRowIndex] = useState<number | null>(null);
  const [catalogEquipmentTypes, setCatalogEquipmentTypes] = useState<CatalogTypeOption[]>([]);
  const [showPersistentTypePicker, setShowPersistentTypePicker] = useState(false);
  const [persistentTypeQuery, setPersistentTypeQuery] = useState('');
  const { getSystemSettings } = useSettings();

  const form = useForm<MachineFormInput, unknown, MachineFormData>({
    resolver: zodResolver(machineFormSchema),
    defaultValues: {
      name:          machine?.name          ?? '',
      type:          machine?.type          ?? initialType          ?? 'Digital Printer',
      equipmentType: machine?.equipmentType ?? initialEquipmentType ?? 'DIGITAL_COLOR',
      status:        machine?.status        ?? 'AVAILABLE',
      speed:         machine?.speed         ?? '',
      maxWidth:      machine?.maxWidth      ?? null,
      maxHeight:     machine?.maxHeight     ?? null,
      operatorCostPerHour: machine?.operatorCostPerHour ?? null,
      energyConsumptionKw: machine?.energyConsumptionKw ?? null,
      costPerHour:      machine?.costPerHour     ?? null,
      speedM2PerHour:   machine?.speedM2PerHour  ?? null,
      inkPerM2:         machine?.inkPerM2        ?? null,
      materialPerM2:    machine?.materialPerM2   ?? null,
      headAmortPerM2:   machine?.headAmortPerM2  ?? null,
      printerAmortPerM2: machine?.printerAmortPerM2 ?? null,
      maintCostPerM2:   machine?.maintCostPerM2  ?? null,
      costClickColor:   machine?.costClickColor  ?? null,
      costClickBW:      machine?.costClickBW     ?? null,
      servicePerClick:  machine?.servicePerClick ?? null,
      maxFormat:        machine?.maxFormat       ?? null,
      maxGramWeight:    machine?.maxGramWeight   ?? null,
      speedPpm:         machine?.speedPpm        ?? null,
      compatibleMaterialIds:    machine?.compatibleMaterialIds    ?? [],
      compatiblePrintMethodIds: machine?.compatiblePrintMethodIds ?? [],
      active: machine?.active ?? true,
      equipmentTypeCatalogItemId: machine?.equipmentTypeCatalogItemId ?? initialEquipmentTypeCatalogItemId ?? null,
    },
  });

  const { formState: { isSubmitting } } = form;
  const rawEquipmentType = useWatch({ control: form.control, name: 'equipmentType' });
  const equipmentType = (rawEquipmentType && rawEquipmentType in EQUIPMENT_TYPE_CONFIG)
    ? rawEquipmentType as keyof typeof EQUIPMENT_TYPE_CONFIG
    : 'DIGITAL_COLOR';

  const handleTypeChange = (value: string) => {
    form.setValue('type', value);
    const found = MACHINE_TYPES.find((t) => t.value === value);
    if (found) form.setValue('equipmentType', found.equipmentType);
  };

  const handleFormSubmit = async (data: MachineFormData) => {
    if (!machine && !data.equipmentTypeCatalogItemId) {
      form.setError('equipmentTypeCatalogItemId', {
        type: 'manual',
        message: 'Asocierea la un tip activ din arbore este obligatorie pentru un utilaj nou.',
      });
      return;
    }

    const payload = {
      ...data,
      speedProfiles,
      maintenanceComponents: maintenanceRows,
    } as MachineFormData;

    await onSubmit(payload);
    onClose();
  };

  const etCfg = EQUIPMENT_TYPE_CONFIG[equipmentType];

  const isDigitalEquipment = equipmentType === 'DIGITAL_COLOR' || equipmentType === 'DIGITAL_MONO';
  const energyConsumptionKw = parseNumber(machine?.energyConsumptionKw ?? 0);
  const hourlyEnergyCost = energyConsumptionKw * electricityCostPerKwh;
  const minuteEnergyCost = hourlyEnergyCost / 60;
  const machineRecord = machine as unknown as Record<string, unknown> | undefined;

  const equipmentCostPerPage = useMemo(() => {
    const purchaseCost = parseNumber(machineRecord?.purchaseCostMdl);
    const expectedLifetimePages = Math.max(1, parseNumber(machineRecord?.expectedLifetimePages, 1));
    if (purchaseCost <= 0) return 0;
    return purchaseCost / expectedLifetimePages;
  }, [machineRecord]);

  useEffect(() => {
    const loadSystemSettings = async () => {
      try {
        const settings = await getSystemSettings();
        const electricityRaw = settings['production_cost.electricity_cost_mdl_per_kwh'];
        const operatorRaw = settings['production_cost.production_operator_cost_mdl_per_hour'];
        if (electricityRaw !== undefined) {
          setElectricityCostPerKwh(parseNumber(electricityRaw, 2.4));
        }
        if (operatorRaw !== undefined) {
          setOperatorCostFromSettings(parseNumber(operatorRaw, 20));
        }
      } catch {
        // Keep defaults when settings API is unavailable.
      }
    };

    void loadSystemSettings();
  }, [getSystemSettings]);

  useEffect(() => {
    if (!isDigitalEquipment || activeTab !== 'TECHNICAL') {
      return;
    }

    const loadMaterials = async () => {
      try {
        const response = await fetch('/api/admin/materials', { credentials: 'include' });
        if (!response.ok) {
          setMaterials([]);
          return;
        }

        const payload = await response.json();
        const normalized = normalizeMaterialsPayload(payload);
        setMaterials(normalized);

        if (normalized.length > 0) {
          const first = normalized[0];
          setSelectedMaterialByRow((prev) => ({ ...prev, 0: prev[0] ?? first }));
        }
      } catch {
        setMaterials([]);
      }
    };

    void loadMaterials();
  }, [activeTab, isDigitalEquipment]);

  useEffect(() => {
    fetch('/api/admin/equipment-types', { credentials: 'include' })
      .then((response) => response.ok ? response.json() : [])
      .then((items) => setCatalogEquipmentTypes(Array.isArray(items) ? items : []))
      .catch(() => setCatalogEquipmentTypes([]));
  }, []);

  const technicalMethodTypes = Object.entries(EQUIPMENT_TYPE_CONFIG)
    .map(([key, cfg]) => ({ key, label: cfg.label, description: cfg.description }));

  const catalogTypeById = useMemo(() => new Map(catalogEquipmentTypes.map((item) => [item.id, item])), [catalogEquipmentTypes]);

  const getCatalogTypePath = (id: string | null | undefined): string => {
    if (!id) return 'Neclasificat';
    const names: string[] = [];
    let current = catalogTypeById.get(id);
    while (current) {
      names.unshift(current.name);
      current = current.parentId ? catalogTypeById.get(current.parentId) : undefined;
    }
    return names.length > 0 ? names.join(' / ') : 'Neclasificat';
  };

  const selectablePersistentTypes = useMemo(() => {
    const normalized = persistentTypeQuery.trim().toLowerCase();
    const activeTypeNodes = catalogEquipmentTypes.filter((item) => item.kind === 'EQUIPMENT_TYPE' && item.isActive);
    if (!normalized) return activeTypeNodes;

    return activeTypeNodes.filter((item) => {
      const path = getCatalogTypePath(item.id);
      return `${item.name} ${item.code} ${path}`.toLowerCase().includes(normalized);
    });
  }, [catalogEquipmentTypes, persistentTypeQuery]);

  const selectedPersistentTypeId = form.watch('equipmentTypeCatalogItemId');
  const selectedPersistentType = selectedPersistentTypeId ? catalogTypeById.get(selectedPersistentTypeId) : null;
  const selectedPersistentTypePath = selectedPersistentType ? getCatalogTypePath(selectedPersistentType.id) : 'Neclasificat';

  const defaultMaintenanceDate = (() => {
    if (!machine?.lastMaintenance) return null;
    const parsed = new Date(machine.lastMaintenance);
    if (Number.isNaN(parsed.getTime())) return null;
    const day = String(parsed.getDate()).padStart(2, '0');
    const month = String(parsed.getMonth() + 1).padStart(2, '0');
    const year = parsed.getFullYear();
    return `${day}.${month}.${year}`;
  })();

  const machineMaintenanceHistory = Array.isArray(machine?.maintenanceHistory) ? machine.maintenanceHistory : [];

  const setSpeedProfileValue = (index: number, key: keyof SpeedProfileRow, value: number) => {
    setSpeedProfiles((current) => current.map((row, rowIndex) => (
      rowIndex === index ? { ...row, [key]: Math.max(0, Math.round(value)) } : row
    )));
  };

  const setMaintenanceRowValue = (index: number, key: keyof MaintenanceRow, value: string | number) => {
    setMaintenanceRows((current) => current.map((row, rowIndex) => {
      if (rowIndex !== index) return row;
      if (key === 'name') {
        return { ...row, name: String(value) };
      }
      const numeric = parseNumber(value, key === 'expectedLifetimePages' ? 1 : 0);
      return {
        ...row,
        [key]: key === 'expectedLifetimePages' ? Math.max(1, Math.round(numeric)) : Math.max(0, numeric),
      };
    }));
  };

  const removeMaintenanceRow = (index: number) => {
    setMaintenanceRows((current) => {
      if (current.length <= 1) {
        return [{ name: '', cost: 0, expectedLifetimePages: 1 }];
      }
      return current.filter((_, rowIndex) => rowIndex !== index);
    });
    setSelectedMaterialByRow((current) => {
      const next = { ...current };
      delete next[index];
      return next;
    });
  };

  const addMaintenanceRow = () => {
    setMaintenanceRows((current) => [...current, { name: '', cost: 0, expectedLifetimePages: 1 }]);
  };

  const openMaterialPicker = (rowIndex: number) => setPickerRowIndex(rowIndex);
  const closeMaterialPicker = () => setPickerRowIndex(null);

  const selectMaterialForRow = (material: MaterialOption) => {
    if (pickerRowIndex === null) return;
    setSelectedMaterialByRow((current) => ({ ...current, [pickerRowIndex]: material }));
    closeMaterialPicker();
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-2xl max-w-5xl w-full max-h-[92vh] overflow-y-auto shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
          <div>
            <h2 className="text-xl font-semibold text-gray-900">
              {machine ? 'Editează echipament' : 'Adaugă echipament'}
            </h2>
            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${etCfg.bg} ${etCfg.color} mt-1 inline-block`}>
              {etCfg.label} · {etCfg.description}
            </span>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-lg transition-colors">
            <X className="h-5 w-5" />
          </button>
        </div>

        <Form form={form} onSubmit={handleFormSubmit} className="p-6 space-y-6">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setActiveTab('GENERAL')} className={`rounded-lg px-3 py-2 text-sm ${activeTab === 'GENERAL' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700'}`}>General</button>
            <button type="button" aria-label="Compatibilities" onClick={() => setActiveTab('COMPATIBILITIES')} className={`rounded-lg px-3 py-2 text-sm ${activeTab === 'COMPATIBILITIES' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700'}`}>Capacități</button>
            <button type="button" aria-label="Technical Parameters" onClick={() => setActiveTab('TECHNICAL')} className={`rounded-lg px-3 py-2 text-sm ${activeTab === 'TECHNICAL' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700'}`}>Costuri</button>
            <button type="button" aria-label="Consumables" onClick={() => setActiveTab('CONSUMABLES')} className={`rounded-lg px-3 py-2 text-sm ${activeTab === 'CONSUMABLES' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700'}`}>Consumabile</button>
            <button type="button" aria-label="Maintenance" onClick={() => setActiveTab('MAINTENANCE')} className={`rounded-lg px-3 py-2 text-sm ${activeTab === 'MAINTENANCE' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700'}`}>Mentenanță</button>
          </div>

          {activeTab === 'GENERAL' && (
          <section className="space-y-5 rounded-2xl border border-gray-200 bg-gray-50/70 p-5">
            <SectionHeading
              title="General"
              description="Datele de bază, categoria de cost și starea operațională a echipamentului."
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField
                name="name"
                render={({ field }) => (
                  <div>
                    <FormLabel required>Nume echipament</FormLabel>
                    <Input {...field} placeholder="ex: Xerox Versant 280, Mimaki UCJV300" />
                    <FormMessage />
                  </div>
                )}
              />
              <FormField
                name="type"
                render={({ field }) => (
                  <div>
                    <FormLabel required>Categorie echipament</FormLabel>
                    <select
                      value={field.value}
                      onChange={(e) => handleTypeChange(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                    >
                      {MACHINE_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>{t.label}</option>
                      ))}
                    </select>
                    <FormMessage />
                  </div>
                )}
              />
            </div>

            <FormField
              name="equipmentType"
              render={({ field }) => (
                <div>
                  <FormLabel required>Metoda tipar</FormLabel>
                  <div className="flex gap-3 flex-wrap">
                    {technicalMethodTypes.map(({ key, label, description }) => (
                      <label
                        key={key}
                        className={`flex flex-col px-4 py-2.5 rounded-lg border-2 cursor-pointer transition-all ${
                          field.value === key ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <input type="radio" value={key} checked={field.value === key} onChange={() => field.onChange(key)} className="sr-only" />
                        <span className="text-sm font-semibold text-blue-700">{label}</span>
                        {description ? <span className="text-xs text-gray-500">{description}</span> : null}
                      </label>
                    ))}
                  </div>
                  <FormMessage />
                </div>
              )}
            />

            <FormField
              name="status"
              render={({ field }) => (
                <div>
                  <FormLabel required>Stare</FormLabel>
                  <div className="flex gap-3 flex-wrap">
                    {(Object.entries(MACHINE_STATUS_CONFIG) as [string, typeof MACHINE_STATUS_CONFIG[keyof typeof MACHINE_STATUS_CONFIG]][]).map(([key, cfg]) => (
                      <label
                        key={key}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg border-2 cursor-pointer transition-all ${
                          field.value === key ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <input type="radio" value={key} checked={field.value === key} onChange={() => field.onChange(key)} className="sr-only" />
                        <span className={`w-2.5 h-2.5 rounded-full ${cfg.dot}`} />
                        <span className={`text-sm font-medium ${cfg.color}`}>{cfg.label}</span>
                      </label>
                    ))}
                  </div>
                  <FormMessage />
                </div>
              )}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-700">
                {defaultMaintenanceDate ? `Last Maintenance: ${defaultMaintenanceDate}` : 'Last Maintenance: —'}
              </div>

              <FormField
                name="active"
                render={({ field }) => (
                  <div className="flex h-full items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3">
                    <input
                      type="checkbox"
                      id="active"
                      checked={field.value}
                      onChange={field.onChange}
                      className="h-4 w-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                    />
                    <label htmlFor="active" className="text-sm font-medium text-gray-700">
                      Echipament activ
                    </label>
                  </div>
                )}
              />
            </div>

            <FormField
              name="description"
              render={({ field }) => (
                <div>
                  <FormLabel>Descriere tehnică</FormLabel>
                  <textarea
                    {...field}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 resize-none"
                    placeholder="Detalii tehnice despre echipament..."
                  />
                  <FormMessage />
                </div>
              )}
            />

            <FormField
              name="notes"
              render={({ field }) => (
                <div>
                  <FormLabel>Observații tehnice</FormLabel>
                  <textarea
                    {...field}
                    rows={2}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 resize-none"
                    placeholder="ex: necesită calibrare săptămânală, consumabile speciale..."
                  />
                  <FormMessage />
                </div>
              )}
            />

            <FormField
              name="equipmentTypeCatalogItemId"
              render={({ field }) => (
                <div className="space-y-2 rounded-lg border border-gray-200 bg-white p-3">
                  <FormLabel>Tip în arbore</FormLabel>
                  <div className="rounded border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800">
                    {selectedPersistentType ? selectedPersistentType.name : 'Neclasificat'}
                    <p className="mt-1 text-xs text-gray-500">{selectedPersistentTypePath}</p>
                  </div>
                  <button
                    type="button"
                    className="rounded border border-blue-300 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50"
                    onClick={() => {
                      setPersistentTypeQuery('');
                      setShowPersistentTypePicker(true);
                    }}
                  >
                    Asociază / Mută în altă ramură
                  </button>
                  <p className="text-xs text-gray-500">Clasificarea persistentă folosește exclusiv noduri active de tip EQUIPMENT_TYPE.</p>

                  {showPersistentTypePicker && (
                    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
                      <div role="dialog" aria-modal="true" aria-label="Asociere tip în arbore" className="w-full max-w-2xl rounded-xl bg-white p-4 shadow-xl">
                        <div className="flex items-center justify-between gap-3">
                          <h4 className="text-base font-semibold text-gray-900">Asociază / Mută în altă ramură</h4>
                          <button type="button" className="rounded p-1 text-gray-500 hover:bg-gray-100" onClick={() => setShowPersistentTypePicker(false)}>
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                        <p className="mt-1 text-xs text-gray-500">Sunt permise doar noduri active EQUIPMENT_TYPE.</p>

                        <Input
                          value={persistentTypeQuery}
                          onChange={(event) => setPersistentTypeQuery(event.target.value)}
                          placeholder="Caută în arbore..."
                          className="mt-3"
                        />

                        <div className="mt-3 max-h-80 overflow-y-auto rounded-lg border border-gray-200">
                          <button
                            type="button"
                            className={`block w-full border-b px-3 py-2 text-left text-sm ${!field.value ? 'bg-blue-50 text-blue-700' : 'hover:bg-gray-50 text-gray-700'}`}
                            onClick={() => {
                              field.onChange(null);
                              setShowPersistentTypePicker(false);
                            }}
                          >
                            Neclasificat
                          </button>

                          {selectablePersistentTypes.map((item) => {
                            const path = getCatalogTypePath(item.id);
                            const selected = field.value === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                className={`block w-full border-b px-3 py-2 text-left text-sm ${selected ? 'bg-blue-50 text-blue-700' : 'hover:bg-gray-50 text-gray-700'}`}
                                onClick={() => {
                                  field.onChange(item.id);
                                  setShowPersistentTypePicker(false);
                                }}
                              >
                                <span className="font-medium">{item.name}</span>
                                <span className="mt-0.5 block text-xs text-gray-500">{path}</span>
                              </button>
                            );
                          })}

                          {selectablePersistentTypes.length === 0 && (
                            <div className="px-3 py-4 text-sm text-gray-500">Nu există tipuri active care corespund căutării.</div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            />
          </section>
          )}

          {activeTab === 'COMPATIBILITIES' && (
          <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5">
            <SectionHeading
              title="Compatibilități"
              description="Selectează materialele și metodele de tipărire pe care le poate procesa acest echipament."
            />

            <FormField
              name="compatibleMaterialIds"
              render={({ field }) => (
                <div>
                  <FormLabel>Materiale compatibile</FormLabel>
                  <MaterialCompatibilitySelector
                    selectedMaterialIds={field.value}
                    onChange={field.onChange}
                  />
                  <FormMessage />
                </div>
              )}
            />

            <FormField
              name="compatiblePrintMethodIds"
              render={({ field }) => (
                <div>
                  <FormLabel>Metode compatibile</FormLabel>
                  <PrintMethodCompatibilitySelector
                    selectedPrintMethodIds={field.value}
                    onChange={field.onChange}
                  />
                  <FormMessage />
                </div>
              )}
            />
          </section>
          )}

          {activeTab === 'TECHNICAL' && (
          <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5">
            <SectionHeading
              title="Parametri tehnici"
              description="Valorile de mai jos sunt folosite pentru estimarea timpului și costului de producție."
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
                <p className="text-sm font-semibold text-gray-800">Tarif operator</p>
                <p className="text-sm text-gray-600">{operatorCostFromSettings.toFixed(2)} MDL/oră</p>
              </div>
              <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
                <p className="text-sm font-semibold text-gray-800">Consum energie pe oră</p>
                <p className="text-sm text-gray-600">{electricityCostPerKwh.toFixed(2)} MDL/kWh</p>
                {energyConsumptionKw > 0 ? (
                  <p className="text-xs text-gray-500">{hourlyEnergyCost.toFixed(2)} MDL/h · {minuteEnergyCost.toFixed(2)} MDL/min</p>
                ) : null}
              </div>
            </div>

            {isDigitalEquipment ? (
              <div className="space-y-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
                <h3 className="text-sm font-semibold text-blue-800">Parametri Digital (cost per click/coală)</h3>
                <p className="text-sm text-blue-700">Cost echipament / pagini: {equipmentCostPerPage.toFixed(2)}</p>
                <p className="text-sm text-blue-700">Tonner</p>

                <div className="rounded-lg border border-blue-200 bg-white p-3">
                  <p className="text-sm font-semibold text-gray-800">Viteză după gramaj</p>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-xs font-semibold text-gray-600">
                    <span>Gramaj</span>
                    <span>Gramaj</span>
                    <span>Viteză</span>
                  </div>
                  <div className="mt-2 space-y-2">
                    {speedProfiles.map((profile, index) => (
                      <div key={`speed-profile-${index}`} className="grid grid-cols-3 gap-2">
                        <Input type="number" value={profile.minWeight} onChange={(event) => setSpeedProfileValue(index, 'minWeight', parseNumber(event.target.value))} />
                        <Input type="number" value={profile.maxWeight} onChange={(event) => setSpeedProfileValue(index, 'maxWeight', parseNumber(event.target.value))} />
                        <Input type="number" value={profile.speedPpm} onChange={(event) => setSpeedProfileValue(index, 'speedPpm', parseNumber(event.target.value))} />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-blue-200 bg-white p-3">
                  <p className="text-sm font-semibold text-gray-800">Consumabile</p>
                  <div className="mt-2 grid grid-cols-4 gap-2 text-xs font-semibold text-gray-600">
                    <span>Denumire</span>
                    <span>Cost</span>
                    <span>Durată pagini</span>
                    <span>Cost / pagină</span>
                  </div>
                  <div className="mt-2 space-y-2">
                    {maintenanceRows.map((row, index) => {
                      const selected = selectedMaterialByRow[index] ?? null;
                      const selectedName = selected?.name ?? (materials[0]?.name ?? 'Alege material');
                      const selectedPrice = selected?.purchasePrice ?? (materials[0]?.purchasePrice ?? null);
                      const costPerPage = row.expectedLifetimePages > 0 ? row.cost / row.expectedLifetimePages : 0;

                      return (
                        <div key={`maintenance-row-${index}`} className="space-y-2 rounded border border-gray-200 p-2">
                          <div className="flex items-center gap-2">
                            <button type="button" className="rounded border border-gray-300 px-3 py-1 text-sm" onClick={() => openMaterialPicker(index)}>
                              {selectedName}
                            </button>
                            <Input readOnly value={selectedPrice ?? ''} />
                          </div>

                          <div className="grid grid-cols-4 gap-2">
                            <Input placeholder="ex: Drum" value={row.name} onChange={(event) => setMaintenanceRowValue(index, 'name', event.target.value)} />
                            <Input type="number" value={row.cost} onChange={(event) => setMaintenanceRowValue(index, 'cost', event.target.value)} />
                            <Input type="number" value={row.expectedLifetimePages} onChange={(event) => setMaintenanceRowValue(index, 'expectedLifetimePages', event.target.value)} />
                            <div className="flex items-center rounded border border-gray-200 px-2 text-sm text-gray-700">{costPerPage.toFixed(2)}</div>
                          </div>
                          <button type="button" className="rounded border border-red-300 px-2 py-1 text-xs text-red-700" onClick={() => removeMaintenanceRow(index)}>
                            Șterge
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <button type="button" className="mt-3 rounded border border-blue-300 px-3 py-1 text-sm text-blue-700" onClick={addMaintenanceRow}>
                    Adaugă consumabil
                  </button>
                </div>
              </div>
            ) : null}

            {/* ===== LARGE FORMAT ===== */}
            {(equipmentType === 'LARGE_FORMAT' || equipmentType === 'UV' || equipmentType === 'DTF' || equipmentType === 'SUBLIMATION') && (
            <div className="space-y-4 rounded-xl border border-purple-200 bg-purple-50 p-4 animate-in fade-in slide-in-from-top-2 duration-300 transition-all">
              <h3 className="text-sm font-semibold text-purple-800">Parametri Large Format (cost per m²)</h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <NumericField name="speedM2PerHour"    label="Viteză" suffix="m²/h" step="0.1" placeholder="20" tooltip="Capacitatea efectivă de producție pe oră. Este folosită la calculul timpului estimat." />
                <NumericField name="inkPerM2"          label="Cerneală" suffix="lei/m²" step="0.001" placeholder="0.80" tooltip="Costul mediu de cerneală consumată pentru un metru pătrat imprimat." />
                <NumericField name="materialPerM2"     label="Material" suffix="lei/m²" step="0.001" placeholder="1.20" tooltip="Costul substratului sau al materialului de bază pentru un metru pătrat." />
                <NumericField name="headAmortPerM2"    label="Amort. cap" suffix="lei/m²" step="0.0001" placeholder="0.15" tooltip="Amortizarea capului de print repartizată per metru pătrat produs." />
                <NumericField name="printerAmortPerM2" label="Amort. imprimantă" suffix="lei/m²" step="0.0001" placeholder="0.30" tooltip="Amortizarea echipamentului principal repartizată per metru pătrat." />
                <NumericField name="maintCostPerM2"    label="Mentenanță" suffix="lei/m²" step="0.0001" placeholder="0.10" tooltip="Cost mediu de întreținere, piese și consumabile auxiliare per metru pătrat." />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <NumericField name="operatorCostPerHour" label="Cost operator" suffix="lei/h" placeholder="25" tooltip="Costul orar al operatorului alocat echipamentului." />
                <NumericField name="maxWidth" label="Lățime max" suffix="mm" step="1" placeholder="3200" tooltip="Lățimea maximă a suportului acceptat de echipament." />
              </div>
            </div>
          )}

          {/* ===== DIGITAL ===== */}
          {(equipmentType === 'DIGITAL_COLOR' || equipmentType === 'DIGITAL_MONO') && (
            <div className="space-y-4 rounded-xl border border-blue-200 bg-blue-50 p-4 animate-in fade-in slide-in-from-top-2 duration-300 transition-all">
              <h3 className="text-sm font-semibold text-blue-800">Parametri Digital (cost per click/coală)</h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <NumericField name="costClickColor"  label="Click color"   suffix="lei/click" step="0.0001" placeholder="0.0850" tooltip="Costul total per pagină color imprimată." />
                <NumericField name="costClickBW"     label="Click A/N"     suffix="lei/click" step="0.0001" placeholder="0.0120" tooltip="Costul total per pagină alb-negru imprimată." />
                <NumericField name="servicePerClick" label="Service/click"  suffix="lei/click" step="0.000001" placeholder="0.005000" tooltip="Taxa de service sau mentenanță repartizată pentru fiecare click imprimat." />
                <NumericField name="speedPpm"        label="Viteză"         suffix="ppm" step="1" placeholder="100" tooltip="Numărul de pagini pe minut folosit pentru estimarea timpului de producție." />
                <NumericField name="maxGramWeight"   label="Gramaj max"     suffix="g/m²" step="1" placeholder="300" tooltip="Gramajul maxim acceptat al hârtiei sau suportului printat." />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  name="maxFormat"
                  render={({ field }) => (
                    <div>
                      <FormLabel>
                        <span className="inline-flex items-center gap-1.5">
                          <span>Format maxim</span>
                          <span
                            title="Formatul maxim al colii sau suportului acceptat de echipament."
                            aria-label="Formatul maxim al colii sau suportului acceptat de echipament."
                            className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-gray-100 text-gray-500 cursor-help"
                          >
                            <Info className="h-3 w-3" />
                          </span>
                        </span>
                      </FormLabel>
                      <select
                        value={field.value ?? ''}
                        onChange={(e) => field.onChange(e.target.value || null)}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="">— selectează —</option>
                        {['A4', 'A3', 'SRA3', 'SRA2', 'B2', 'B1'].map((f) => (
                          <option key={f} value={f}>{f}</option>
                        ))}
                      </select>
                    </div>
                  )}
                />
                <NumericField name="operatorCostPerHour" label="Cost operator" suffix="lei/h" placeholder="20" tooltip="Costul orar al operatorului alocat acestei imprimante." />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <NumericField name="maxWidth"  label="Lățime max"   suffix="mm" step="1" tooltip="Lățimea maximă acceptată pentru coli sau suporturi speciale." />
                <NumericField name="maxHeight" label="Înălțime max" suffix="mm" step="1" tooltip="Înălțimea maximă acceptată pentru coli sau suporturi speciale." />
              </div>
            </div>
          )}

          {/* ===== HOURLY / OTHER ===== */}
          {!(equipmentType === 'DIGITAL_COLOR' || equipmentType === 'DIGITAL_MONO' || equipmentType === 'LARGE_FORMAT' || equipmentType === 'UV' || equipmentType === 'DTF' || equipmentType === 'SUBLIMATION') && (
            <div className="space-y-4 rounded-xl border border-orange-200 bg-orange-50 p-4 animate-in fade-in slide-in-from-top-2 duration-300 transition-all">
              <h3 className="text-sm font-semibold text-orange-800">Parametri Orar (cost per oră)</h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <NumericField name="costPerHour"         label="Cost mașină"    suffix="lei/h" placeholder="50" tooltip="Costul de funcționare al echipamentului pentru o oră de lucru." />
                <NumericField name="operatorCostPerHour" label="Cost operator"  suffix="lei/h" placeholder="25" tooltip="Tariful orar al operatorului necesar pentru utilizarea echipamentului." />
                <NumericField name="energyConsumptionKw" label="Consum energie" suffix="kW"    placeholder="3.5" tooltip="Consum energetic mediu pe oră, folosit la calculul costului total." />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  name="speed"
                  render={({ field }) => (
                    <div>
                      <FormLabel>
                        <span className="inline-flex items-center gap-1.5">
                          <span>Viteză (opțional)</span>
                          <span
                            title="Descriere operațională liberă a vitezei: mm/s, cicluri/h, bucăți/oră sau alt indicator util operatorilor."
                            aria-label="Descriere operațională liberă a vitezei: mm/s, cicluri/h, bucăți/oră sau alt indicator util operatorilor."
                            className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-gray-100 text-gray-500 cursor-help"
                          >
                            <Info className="h-3 w-3" />
                          </span>
                        </span>
                      </FormLabel>
                      <Input {...field} value={field.value ?? ''} placeholder="ex: 1000 mm/s, 200 cicluri/h" />
                    </div>
                  )}
                />
                <NumericField name="maxWidth" label="Lățime max" suffix="mm" step="1" tooltip="Lățimea maximă de lucru admisă pentru această operațiune tehnologică." />
              </div>
            </div>
          )}
          </section>
          )}

          {activeTab === 'MAINTENANCE' && (
            <section className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5">
              <SectionHeading
                title="Mentenanță"
                description="Istoric operațiuni de service și corecții pentru utilaj."
              />

              {machineMaintenanceHistory.length > 0 ? (
                <div className="space-y-2">
                  {machineMaintenanceHistory.map((entry, index) => (
                    <div key={entry.id ?? `${index}`} className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700">
                      <p className="font-medium">{entry.type ?? 'Preventive'}</p>
                      {entry.description ? <p>{entry.description}</p> : null}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500">Nu există intrări de mentenanță.</p>
              )}

              <button type="button" className="rounded border border-blue-300 px-3 py-2 text-sm text-blue-700">
                Add Maintenance
              </button>
            </section>
          )}

          {/* Consumabile Utilaj */}
          {activeTab === 'CONSUMABLES' && (
            <section className="rounded-2xl border border-gray-200 bg-white p-5">
              <EquipmentConsumables
                machineId={machine?.id || null}
                initialConsumables={machine?.consumables || []}
              />
            </section>
          )}

          {pickerRowIndex !== null ? (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50">
              <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-lg bg-white p-4">
                <h4 className="text-lg font-semibold text-gray-900">Selectează materialul</h4>
                {materials.length > 0 ? (
                  <div className="mt-3 space-y-2">
                    {materials.map((material) => (
                      <button
                        key={material.id}
                        type="button"
                        className="w-full rounded border border-gray-200 px-3 py-2 text-left text-sm hover:bg-gray-50"
                        onClick={() => selectMaterialForRow(material)}
                      >
                        {material.name}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-gray-500">Nu există materiale disponibile</p>
                )}
                <div className="mt-4 flex justify-end">
                  <button type="button" className="rounded border border-gray-300 px-3 py-2 text-sm" onClick={closeMaterialPicker}>Închide</button>
                </div>
              </div>
            </div>
          ) : null}

          {/* Acțiuni */}
          <div className="sticky bottom-0 z-10 flex gap-3 border-t border-gray-200 bg-white/95 px-0 py-4 backdrop-blur">
            <Button type="button" variant="ghost" onClick={onClose} className="flex-1">
              Anulează
            </Button>
            <Button type="submit" variant="primary" loading={isSubmitting} className="flex-1">
              {machine ? 'Actualizează' : 'Adaugă echipament'}
            </Button>
          </div>
        </Form>
      </div>
    </div>
  );
}
