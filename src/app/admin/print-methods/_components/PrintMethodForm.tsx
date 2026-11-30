"use client";

import { useCallback, useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import type { PrintMethodWithRelations, CreatePrintMethodInput } from "@/modules/print-methods/types";
import { PRINT_METHOD_TYPES } from "@/modules/print-methods/types";
import { useMachines } from "@/modules/machines/useMachines";
import type { Machine } from "@/modules/machines/types";
import { MACHINE_TYPES, normalizeEquipmentType } from "@/modules/machines/types";
import { Form } from "@/components/ui/Form";
import { FormField } from "@/components/ui/FormField";
import { FormLabel } from "@/components/ui/FormLabel";
import { FormMessage } from "@/components/ui/FormMessage";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

const PRESET_PRINT_METHOD_VALUES = PRINT_METHOD_TYPES.map((item) => item.value);

function normalizeMethodGroup(value?: string | null): 'DIGITAL' | 'LARGE_FORMAT' | 'HOURLY' {
  const normalized = String(value || '').trim().toUpperCase().replace(/[-\s]+/g, '_');

  if (['DIGITAL', 'DIGITAL_COLOR', 'DIGITAL_MONO', 'OFFSET', 'OFFSET_PRESS'].includes(normalized)) {
    return 'DIGITAL';
  }

  if (['LARGE_FORMAT', 'UV', 'DTF', 'SUBLIMATION', 'INKJET', 'LATEX', 'SERIGRAFIE'].includes(normalized)) {
    return 'LARGE_FORMAT';
  }

  return 'HOURLY';
}

function getCanonicalEquipmentType(value?: string | null): string | null {
  if (!value) return null;

  const canonical = normalizeEquipmentType(value);
  const isKnownType = MACHINE_TYPES.some((type) => type.equipmentType === canonical || type.value === value || type.label === value);

  return isKnownType ? canonical : null;
}

function getDigitalSpeedCostRows(machine: Machine): Array<{ label: string; ppm: number; costPerPage: number }> {
  const digitalMachine = machine as Machine & {
    purchaseCostMdl?: number | null;
    expectedLifetimePages?: number | null;
    maintenanceComponents?: Array<{ cost?: number | null; expectedLifetimePages?: number | null }>;
    tonerConsumables?: Array<{ cost?: number | null; yieldPages?: number | null }>;
    powerConsumptionKw?: number | null;
    electricityCostPerKwh?: number | null;
    speedProfiles?: Array<{ minWeight?: number | null; maxWeight?: number | null; speedPpm?: number | null }>;
  };

  const purchaseCost = Number(digitalMachine.purchaseCostMdl ?? 0);
  const lifetimePages = Math.max(Number(digitalMachine.expectedLifetimePages ?? 0), 1);
  const equipmentAmortization = purchaseCost > 0 ? purchaseCost / lifetimePages : 0;

  const maintenanceCost = (digitalMachine.maintenanceComponents ?? []).reduce((sum, item) => {
    const componentCost = Number(item?.cost ?? 0);
    const componentLifetime = Math.max(Number(item?.expectedLifetimePages ?? 0), 1);
    return sum + (componentCost > 0 ? componentCost / componentLifetime : 0);
  }, 0);

  const tonerCost = (digitalMachine.tonerConsumables ?? []).reduce((sum, item) => {
    const consumableCost = Number(item?.cost ?? 0);
    const yieldPages = Math.max(Number(item?.yieldPages ?? 0), 1);
    return sum + (consumableCost > 0 ? consumableCost / yieldPages : 0);
  }, 0);

  const clickCost = Math.max(Number(machine.costClickColor ?? 0), Number(machine.costClickBW ?? 0)) + Number(machine.servicePerClick ?? 0);
  const powerConsumption = Number(digitalMachine.powerConsumptionKw ?? machine.energyConsumptionKw ?? 0);
  const electricityCostPerKwh = Number(digitalMachine.electricityCostPerKwh ?? 2.4);
  const operatorCostPerHour = Number(machine.operatorCostPerHour ?? 20);
  const fixedCostPerPage = equipmentAmortization + maintenanceCost + tonerCost + clickCost;

  const profileRows = (digitalMachine.speedProfiles ?? [])
    .filter((profile) => Number(profile?.speedPpm ?? 0) > 0)
    .map((profile) => {
      const ppm = Number(profile?.speedPpm ?? 0);
      const pagesPerHour = ppm * 60;
      const timeDrivenCost = pagesPerHour > 0 ? ((operatorCostPerHour + (powerConsumption * electricityCostPerKwh)) / pagesPerHour) : 0;
      const minWeight = Number(profile?.minWeight ?? 0);
      const maxWeight = Number(profile?.maxWeight ?? 0);

      return {
        label: `${minWeight}-${maxWeight} g/m²`,
        ppm,
        costPerPage: fixedCostPerPage + timeDrivenCost,
      };
    });

  if (profileRows.length > 0) return profileRows;

  const fallbackPpm = Math.max(Number(machine.speedPpm ?? 0), 0);
  const fallbackPagesPerHour = fallbackPpm > 0 ? fallbackPpm * 60 : 0;
  const fallbackTimeDriven = fallbackPagesPerHour > 0 ? ((operatorCostPerHour + (powerConsumption * electricityCostPerKwh)) / fallbackPagesPerHour) : 0;

  return [{
    label: 'Profil implicit',
    ppm: fallbackPpm,
    costPerPage: fixedCostPerPage + fallbackTimeDriven,
  }];
}

// Validation schema
const printMethodFormSchema = z.object({
  type: z.string().min(1, "Tipul este obligatoriu"),
  methodMode: z.enum(['INHOUSE', 'OUTSOURCE', 'MIXED']),
  isOutsourced: z.boolean(),
  baseCost: z.number().min(0, "Costul de bază trebuie să fie pozitiv").optional().nullable(),
  costPerM2: z.number().min(0, "Costul per m² trebuie să fie pozitiv").optional().nullable(),
  costPerSheet: z.number().min(0, "Costul per coală trebuie să fie pozitiv").optional().nullable(),
  costFurnizorPerM2: z.number().min(0, "Costul furnizor per m² trebuie să fie pozitiv").optional().nullable(),
  costFurnizorPerUnit: z.number().min(0, "Costul furnizor per unitate trebuie să fie pozitiv").optional().nullable(),
  termenFurnizor: z.string().optional().nullable(),
  markup: z.number().min(0, "Markup trebuie să fie pozitiv").optional().nullable(),
  speed: z.string().optional().nullable(),
  colorMode: z.string().optional().nullable(),
  maxWidth: z.number().int().min(0, "Lățimea trebuie să fie pozitivă").optional().nullable(),
  maxHeight: z.number().int().min(0, "Înălțimea trebuie să fie pozitivă").optional().nullable(),
  description: z.string().optional().nullable(),
  active: z.boolean(),
  compatibleMaterialIds: z.array(z.string()),
  compatibleEquipmentIds: z.array(z.string()),
});

type PrintMethodFormData = z.output<typeof printMethodFormSchema>;

interface PrintMethodFormProps {
  printMethod?: PrintMethodWithRelations | null;
  onClose: () => void;
  onSave: (data: CreatePrintMethodInput) => Promise<void>;
  typeOptions?: Array<{ value: string; label: string; icon?: string }>;
}

export function deriveCompatibleMaterialIds(
  machines: Array<{ id: string; compatibleMaterialIds?: string[] | null }>,
  selectedEquipmentIds: string[] = []
) {
  return Array.from(
    new Set(
      machines
        .filter((machine) => selectedEquipmentIds.includes(machine.id))
        .flatMap((machine) => machine.compatibleMaterialIds || [])
    )
  );
}

export function PrintMethodForm({ printMethod, onClose, onSave, typeOptions }: PrintMethodFormProps) {
  const { getMachines } = useMachines();
  const [machines, setMachines] = useState<Machine[]>([]);
  const [partners, setPartners] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedPartnerId, setSelectedPartnerId] = useState<string>('');
  const [isMachinePickerOpen, setIsMachinePickerOpen] = useState(false);
  const [activeMachineId, setActiveMachineId] = useState<string | null>(null);
  const resolvedTypeOptions = typeOptions && typeOptions.length > 0 ? typeOptions : [...PRINT_METHOD_TYPES];
  const printMethodId = printMethod?.id ?? null;

  const form = useForm<PrintMethodFormData>({
    resolver: zodResolver(printMethodFormSchema),
    defaultValues: {
      type: printMethod?.type || "Digital Color",
      methodMode: printMethod?.isOutsourced ? 'OUTSOURCE' : 'INHOUSE',
      isOutsourced: printMethod?.isOutsourced ?? false,
      baseCost: printMethod?.baseCost ?? null,
      costPerM2: printMethod?.costPerM2 ?? null,
      costPerSheet: printMethod?.costPerSheet ?? null,
      costFurnizorPerM2: printMethod?.costFurnizorPerM2 ?? null,
      costFurnizorPerUnit: printMethod?.costFurnizorPerUnit ?? null,
      termenFurnizor: printMethod?.termenFurnizor ?? "",
      markup: printMethod?.markup ?? null,
      speed: printMethod?.speed || "",
      colorMode: printMethod?.colorMode || "",
      maxWidth: printMethod?.maxWidth ?? null,
      maxHeight: printMethod?.maxHeight ?? null,
      description: printMethod?.description || "",
      active: printMethod?.active ?? true,
      compatibleMaterialIds: printMethod?.compatibleMaterials?.map((material) => material.id) || [],
      compatibleEquipmentIds: printMethod?.compatibleEquipment?.map((machine) => machine.id) || [],
    },
  });

  const { formState: { isSubmitting } } = form;
  const methodMode = useWatch({ control: form.control, name: "methodMode" });
  const selectedPrintMethodType = useWatch({ control: form.control, name: "type" }) || "Digital Color";
  const selectedEquipmentIds = useWatch({
    control: form.control,
    name: "compatibleEquipmentIds",
    defaultValue: [] as string[],
  });
  const selectedMachineIds = useWatch({
    control: form.control,
    name: "compatibleEquipmentIds",
    defaultValue: [] as string[],
  });
  const isPresetTypeSelected = PRESET_PRINT_METHOD_VALUES.includes(selectedPrintMethodType as (typeof PRESET_PRINT_METHOD_VALUES)[number]);
  const isOutsourced = methodMode === 'OUTSOURCE';
  const isMixed = methodMode === 'MIXED';

  const compatibleMachines = machines.filter((machine) => {
    if (!isPresetTypeSelected) return true;

    const selectedType = getCanonicalEquipmentType(selectedPrintMethodType);
    if (!selectedType) return true;

    const machineType = getCanonicalEquipmentType(machine.equipmentType ?? machine.type);
    return machineType === selectedType;
  });
  const selectedMachines = compatibleMachines.filter((machine) => selectedMachineIds.includes(machine.id));
  const visibleMachines = selectedMachines.length > 0 ? selectedMachines : compatibleMachines;
  const activeMachine = selectedMachines.find((machine) => machine.id === activeMachineId) ?? null;

  useEffect(() => {
    const loadData = async () => {
      const machineData = await getMachines();
      setMachines(machineData.filter((machine) => machine.active));

      try {
        const response = await fetch('/api/suppliers');
        if (!response.ok) {
          setPartners([]);
          return;
        }
        const data = await response.json();
        const items = Array.isArray(data?.items) ? data.items : [];
        setPartners(items.filter((item: { id?: string; name?: string }) => item && item.id && item.name));
      } catch {
        setPartners([]);
      }
    };

    void loadData();
  }, [getMachines]);

  const resetFormValues = useCallback(() => {
    form.reset({
      type: printMethod?.type || "Digital Color",
      methodMode: printMethod?.isOutsourced ? 'OUTSOURCE' : 'INHOUSE',
      isOutsourced: printMethod?.isOutsourced ?? false,
      baseCost: printMethod?.baseCost ?? null,
      costPerM2: printMethod?.costPerM2 ?? null,
      costPerSheet: printMethod?.costPerSheet ?? null,
      costFurnizorPerM2: printMethod?.costFurnizorPerM2 ?? null,
      costFurnizorPerUnit: printMethod?.costFurnizorPerUnit ?? null,
      termenFurnizor: printMethod?.termenFurnizor ?? "",
      markup: printMethod?.markup ?? null,
      speed: printMethod?.speed || "",
      colorMode: printMethod?.colorMode || "",
      maxWidth: printMethod?.maxWidth ?? null,
      maxHeight: printMethod?.maxHeight ?? null,
      description: printMethod?.description || "",
      active: printMethod?.active ?? true,
      compatibleMaterialIds: printMethod?.compatibleMaterials?.map((material) => material.id) || [],
      compatibleEquipmentIds: printMethod?.compatibleEquipment?.map((machine) => machine.id) || [],
    });
  }, [form, printMethod]);

  // Reset form when printMethod changes (for switching between create/edit or between different methods)
  useEffect(() => {
    resetFormValues();
  }, [resetFormValues]);

  useEffect(() => {
    if (isOutsourced) {
      form.setValue("compatibleMaterialIds", []);
      form.setValue("compatibleEquipmentIds", []);
    }
  }, [isOutsourced, form]);

  useEffect(() => {
    if (!machines.length) {
      return;
    }

    const validEquipmentIds = (form.getValues("compatibleEquipmentIds") || []).filter((id: string) =>
      compatibleMachines.some((machine) => machine.id === id)
    );

    if (validEquipmentIds.length !== (form.getValues("compatibleEquipmentIds") || []).length) {
      form.setValue("compatibleEquipmentIds", validEquipmentIds, { shouldDirty: true, shouldTouch: true });
    }

    const derivedMaterialIds = deriveCompatibleMaterialIds(machines, selectedEquipmentIds);
    const current = form.getValues("compatibleMaterialIds") || [];
    const isSame = derivedMaterialIds.length === current.length && derivedMaterialIds.every((id: string) => current.includes(id));

    if (!isSame) {
      form.setValue("compatibleMaterialIds", derivedMaterialIds, { shouldDirty: true, shouldTouch: true });
    }
  }, [machines, selectedEquipmentIds, compatibleMachines, form]);

  const handleFormSubmit = async (data: PrintMethodFormData) => {
    const { compatibleMaterialIds: _compatibleMaterialIds, methodMode: _methodMode } = data;
    const normalizedPayload: CreatePrintMethodInput = {
      type: data.type,
      name: data.type,
      isOutsourced: _methodMode === 'OUTSOURCE',
      baseCost: data.baseCost ?? undefined,
      costPerM2: data.costPerM2 ?? undefined,
      costPerSheet: data.costPerSheet ?? undefined,
      costFurnizorPerM2: data.costFurnizorPerM2 ?? undefined,
      costFurnizorPerUnit: data.costFurnizorPerUnit ?? undefined,
      termenFurnizor: data.termenFurnizor ?? undefined,
      markup: data.markup ?? undefined,
      speed: data.speed ?? undefined,
      colorMode: data.colorMode ?? undefined,
      maxWidth: data.maxWidth ?? undefined,
      maxHeight: data.maxHeight ?? undefined,
      description: data.description ?? undefined,
      active: data.active,
      compatibleEquipmentIds: data.compatibleEquipmentIds ?? [],
      compatibleMaterialIds: data.compatibleMaterialIds ?? [],
    };

    await onSave(normalizedPayload);
    onClose();
  };

  const toggleMachine = (machineId: string) => {
    const currentIds = form.getValues("compatibleEquipmentIds") || [];
    const newIds = currentIds.includes(machineId)
      ? currentIds.filter((id: string) => id !== machineId)
      : [...currentIds, machineId];
    form.setValue("compatibleEquipmentIds", newIds);
  };

  return (
    <>
      <Modal isOpen={true} onClose={onClose} size="md">
        <div className="bg-white rounded-xl shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between rounded-t-xl">
          <div>
            <h2 className="text-xl font-semibold text-gray-900">
              {printMethod ? "Editează metodă de imprimare" : "Adaugă metodă de imprimare"}
            </h2>
          </div>
        </div>

        {/* Form */}
        <Form form={form} onSubmit={handleFormSubmit} className="px-6 py-5 overflow-y-auto max-h-[calc(86vh-140px)]">

          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4">
              <FormField
                name="type"
                render={({ field }) => (
                  <div>
                    <FormLabel required>Tip metodă</FormLabel>
                    <select
                      {...field}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    >
                      {resolvedTypeOptions.map((type) => (
                        <option key={type.value} value={type.value}>
                          {type.icon ? `${type.icon} ` : ''}{type.label}
                        </option>
                      ))}
                    </select>
                    <FormMessage />
                  </div>
                )}
              />
            </div>

            <FormField
              name="methodMode"
              render={({ field }) => (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                  <div className="mb-2 text-sm font-medium text-amber-800">Sursă metodă</div>
                  <div className="flex flex-wrap gap-3">
                    {[
                      { value: 'INHOUSE', label: 'Inhouse' },
                      { value: 'OUTSOURCE', label: 'Outsource' },
                      { value: 'MIXED', label: 'Mixt' },
                    ].map((option) => {
                      const checked = field.value === option.value;

                      return (
                        <label
                          key={option.value}
                          className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${
                            checked
                              ? 'border-blue-500 bg-blue-50 text-blue-700'
                              : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const nextValue = option.value as 'INHOUSE' | 'OUTSOURCE' | 'MIXED';
                              field.onChange(nextValue);
                              form.setValue('isOutsourced', nextValue === 'OUTSOURCE', { shouldDirty: true, shouldTouch: true });
                            }}
                            className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                          />
                          <span>{option.label}</span>
                        </label>
                      );
                    })}
                  </div>
                  <FormMessage />
                </div>
              )}
            />

            {isOutsourced && (
              <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-3">
                <div className="mb-2 text-sm font-medium text-gray-800">Partener la care tipărim</div>
                <select
                  value={selectedPartnerId}
                  onChange={(event) => setSelectedPartnerId(event.target.value)}
                  aria-label="Partener la care tipărim"
                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">{partners.length ? 'Selectează partenerul' : 'Nu există parteneri'}</option>
                  {partners.map((partner) => (
                    <option key={partner.id} value={partner.id}>
                      {partner.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {methodMode !== 'OUTSOURCE' && (
              <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-3">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <div className="text-sm font-medium text-gray-800">
                    {methodMode === 'MIXED' ? 'Imprimante interne selectate' : 'Imprimantă internă'}
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setIsMachinePickerOpen(true)}
                    className="whitespace-nowrap"
                  >
                    Selectează imprimante
                  </Button>
                </div>

                {visibleMachines.length === 0 ? (
                  <p className="text-sm text-gray-500">Nu ai selectat nicio imprimantă.</p>
                ) : (
                  <div className="space-y-2">
                    {visibleMachines.map((machine) => {
                      const isSelected = selectedMachineIds.includes(machine.id);

                      return (
                        <div
                          key={machine.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setActiveMachineId((current) => (current === machine.id ? null : machine.id))}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              setActiveMachineId((current) => (current === machine.id ? null : machine.id));
                            }
                          }}
                          className={`w-full flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm text-left transition-colors cursor-pointer ${
                            activeMachineId === machine.id
                              ? 'border-blue-300 bg-blue-50 text-blue-900'
                              : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'
                          }`}
                        >
                          <span>{machine.name}</span>
                          <span className="flex items-center gap-2">
                            <span className={`text-[10px] font-medium px-2 py-1 rounded-full ${isSelected ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>
                              {isSelected ? 'Selectată' : 'Compatibilă'}
                            </span>
                            {isSelected && (
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  toggleMachine(machine.id);
                                }}
                                className="text-xs font-medium text-red-600 hover:text-red-700"
                              >
                                Elimină
                              </button>
                            )}
                          </span>
                        </div>
                      );
                    })}

                    {activeMachine && (
                      <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-3 text-xs text-blue-900 space-y-2">
                        <div className="font-semibold">Costuri {activeMachine.name}</div>

                        {normalizeMethodGroup(activeMachine.equipmentType ?? activeMachine.type) === 'DIGITAL' && (
                          <div className="space-y-2">
                            <div className="rounded border border-blue-200 bg-white/70">
                              <div className="grid grid-cols-[1fr_auto_auto] gap-2 px-2 py-1 text-[11px] font-semibold text-blue-900 border-b border-blue-100">
                                <span>Profil</span>
                                <span>PPM</span>
                                <span>Cost/pag</span>
                              </div>
                              {getDigitalSpeedCostRows(activeMachine).map((row) => (
                                <div key={`${activeMachine.id}-${row.label}-${row.ppm}`} className="grid grid-cols-[1fr_auto_auto] gap-2 px-2 py-1 text-[11px] text-blue-900">
                                  <span>{row.label}</span>
                                  <span className="font-medium">{row.ppm > 0 ? row.ppm : '-'}</span>
                                  <span className="font-semibold">{row.costPerPage.toFixed(4)} lei</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {normalizeMethodGroup(activeMachine.equipmentType ?? activeMachine.type) === 'LARGE_FORMAT' && (
                          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                            <span>Cerneală / m²:</span>
                            <span className="font-medium">{Number(activeMachine.inkPerM2 ?? 0).toFixed(4)} lei</span>
                            <span>Material / m²:</span>
                            <span className="font-medium">{Number(activeMachine.materialPerM2 ?? 0).toFixed(4)} lei</span>
                            <span>Mentenanță / m²:</span>
                            <span className="font-medium">{Number(activeMachine.maintCostPerM2 ?? 0).toFixed(4)} lei</span>
                          </div>
                        )}

                        {normalizeMethodGroup(activeMachine.equipmentType ?? activeMachine.type) === 'HOURLY' && (
                          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                            <span>Cost mașină / oră:</span>
                            <span className="font-medium">{Number(activeMachine.costPerHour ?? 0).toFixed(2)} lei</span>
                            <span>Cost operator / oră:</span>
                            <span className="font-medium">{Number(activeMachine.operatorCostPerHour ?? 0).toFixed(2)} lei</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Costs */}
            {(isOutsourced || isMixed) && (
              <div>
                <FormLabel className="mb-2 block">Costuri Furnizor</FormLabel>
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    name="costFurnizorPerM2"
                    render={({ field }) => (
                      <div>
                        <FormLabel className="text-xs text-gray-600">Cost furnizor per m² (lei)</FormLabel>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="0.00"
                          {...field}
                          value={field.value ?? ""}
                          onChange={(e) => {
                            const val = e.target.value ? parseFloat(e.target.value) : null;
                            field.onChange(val !== null && !isNaN(val) ? val : null);
                          }}
                        />
                        <FormMessage />
                      </div>
                    )}
                  />

                  <FormField
                    name="costFurnizorPerUnit"
                    render={({ field }) => (
                      <div>
                        <FormLabel className="text-xs text-gray-600">Cost furnizor per unitate (lei)</FormLabel>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="0.00"
                          {...field}
                          value={field.value ?? ""}
                          onChange={(e) => {
                            const val = e.target.value ? parseFloat(e.target.value) : null;
                            field.onChange(val !== null && !isNaN(val) ? val : null);
                          }}
                        />
                        <FormMessage />
                      </div>
                    )}
                  />

                  <FormField
                    name="termenFurnizor"
                    render={({ field }) => (
                      <div>
                        <FormLabel className="text-xs text-gray-600">Termen furnizor</FormLabel>
                        <Input
                          {...field}
                          value={field.value || ""}
                          placeholder="ex: 3-5 zile lucrătoare"
                        />
                        <FormMessage />
                      </div>
                    )}
                  />

                  <FormField
                    name="markup"
                    render={({ field }) => (
                      <div>
                        <FormLabel className="text-xs text-gray-600">Markup (%)</FormLabel>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="ex: 25"
                          {...field}
                          value={field.value ?? ""}
                          onChange={(e) => {
                            const val = e.target.value ? parseFloat(e.target.value) : null;
                            field.onChange(val !== null && !isNaN(val) ? val : null);
                          }}
                        />
                        <FormMessage />
                      </div>
                    )}
                  />
                </div>
              </div>
            )}

            {/* Dimensions */}
            {!isOutsourced && <div>
              <FormLabel className="mb-2 block">Dimensiuni maxime</FormLabel>
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  name="maxWidth"
                  render={({ field }) => (
                    <div>
                      <FormLabel className="text-xs text-gray-600">Lățime (mm)</FormLabel>
                      <Input
                        type="number"
                        min="0"
                        placeholder="ex: 3200"
                        {...field}
                        value={field.value ?? ""}
                        onChange={(e) => {
                          const val = e.target.value ? parseInt(e.target.value) : null;
                          field.onChange(val !== null && !isNaN(val) ? val : null);
                        }}
                      />
                      <FormMessage />
                    </div>
                  )}
                />

                <FormField
                  name="maxHeight"
                  render={({ field }) => (
                    <div>
                      <FormLabel className="text-xs text-gray-600">Înălțime (mm)</FormLabel>
                      <Input
                        type="number"
                        min="0"
                        placeholder="ex: 2000"
                        {...field}
                        value={field.value ?? ""}
                        onChange={(e) => {
                          const val = e.target.value ? parseInt(e.target.value) : null;
                          field.onChange(val !== null && !isNaN(val) ? val : null);
                        }}
                      />
                      <FormMessage />
                    </div>
                  )}
                />
              </div>
            </div>}

            {/* Description */}
            <FormField
              name="description"
              render={({ field }) => (
                <div>
                  <FormLabel>Descriere tehnică</FormLabel>
                  <textarea
                    {...field}
                    value={field.value || ""}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    placeholder="Detalii tehnice despre metodă..."
                  />
                  <FormMessage />
                </div>
              )}
            />

            {/* Active Status */}
            <FormField
              name="active"
              render={({ field }) => (
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="active"
                    checked={field.value}
                    onChange={field.onChange}
                    className="w-4 h-4 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
                  />
                  <label htmlFor="active" className="text-sm font-medium text-gray-700">
                    Metodă activă (disponibilă în producție)
                  </label>
                  <FormMessage />
                </div>
              )}
            />
          </div>
        </Form>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t bg-gray-50 rounded-b-xl">
          <div className="text-xs text-gray-500">
            {printMethodId ? `ID: ${printMethodId}` : 'Metodă nouă'}
          </div>
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
            >
              Anulează
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isSubmitting}
              onClick={() => form.handleSubmit(handleFormSubmit)()}
            >
              {printMethod ? 'Actualizează' : 'Creează'}
            </Button>
          </div>
        </div>
        </div>
      </Modal>

      {isMachinePickerOpen && methodMode !== 'OUTSOURCE' && (
        <Modal isOpen={isMachinePickerOpen} onClose={() => setIsMachinePickerOpen(false)} size="md">
          <div className="bg-white rounded-xl shadow-2xl">
            <div className="px-6 py-4 border-b border-gray-200">
              <h3 className="text-lg font-semibold text-gray-900">Selectează imprimantele</h3>
              <p className="mt-1 text-sm text-gray-500">Bifează echipamentele care pot utiliza această metodă.</p>
            </div>
            <div className="max-h-[55vh] overflow-y-auto px-6 py-4 space-y-2">
              {compatibleMachines.length === 0 ? (
                <p className="text-sm text-gray-500">Nu există imprimante compatibile pentru tipul selectat.</p>
              ) : (
                compatibleMachines.map((machine) => {
                  const checked = selectedMachineIds.includes(machine.id);

                  return (
                    <label
                      key={machine.id}
                      className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm transition-colors ${
                        checked
                          ? 'border-blue-300 bg-blue-50 text-blue-900'
                          : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMachine(machine.id)}
                        className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="font-medium">{machine.name}</span>
                    </label>
                  );
                })
              )}
            </div>
            <div className="px-6 py-4 border-t border-gray-200 flex items-center justify-end">
              <Button type="button" variant="primary" onClick={() => setIsMachinePickerOpen(false)}>
                Gata
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
