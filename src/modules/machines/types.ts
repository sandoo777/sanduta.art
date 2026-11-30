import { Printer, PrinterCheck, Scissors, Layers, Gauge, MoreHorizontal, Cpu, Zap } from 'lucide-react';

export type MachineStatus = 'AVAILABLE' | 'BUSY' | 'MAINTENANCE';
export type EquipmentType =
  | 'DIGITAL_COLOR'
  | 'DIGITAL_MONO'
  | 'UV'
  | 'LARGE_FORMAT'
  | 'DTF'
  | 'SUBLIMATION'
  | 'OFFSET'
  | 'EMBROIDERY'
  | 'PLOTTER_CUTTING';

export type LegacyEquipmentType = 'DIGITAL' | 'HOURLY';
export type EquipmentTypeInput = EquipmentType | LegacyEquipmentType;

export const EQUIPMENT_TYPE_CONFIG: Record<EquipmentType, { label: string; description: string; unit: string; color: string; bg: string }> = {
  DIGITAL_COLOR:   { label: 'Digital Color', description: 'Cost pe pagină / click color', unit: 'click', color: 'text-blue-700', bg: 'bg-blue-100' },
  DIGITAL_MONO:    { label: 'Digital Mono', description: 'Cost pe pagină / click mono', unit: 'click', color: 'text-indigo-700', bg: 'bg-indigo-100' },
  UV:             { label: 'UV', description: 'Imprimare pe m²', unit: 'm²', color: 'text-violet-700', bg: 'bg-violet-100' },
  LARGE_FORMAT:   { label: 'Large Format', description: 'Imprimare pe m²', unit: 'm²', color: 'text-purple-700', bg: 'bg-purple-100' },
  DTF:            { label: 'DTF', description: 'Cost pe m² / print', unit: 'm²', color: 'text-pink-700', bg: 'bg-pink-100' },
  SUBLIMATION:    { label: 'Sublimation', description: 'Cost pe m² / transfer', unit: 'm²', color: 'text-fuchsia-700', bg: 'bg-fuchsia-100' },
  OFFSET:         { label: 'Offset', description: 'Cost pe oră / tiraj', unit: 'oră', color: 'text-amber-700', bg: 'bg-amber-100' },
  EMBROIDERY:     { label: 'Embroidery', description: 'Cost pe oră', unit: 'oră', color: 'text-orange-700', bg: 'bg-orange-100' },
  PLOTTER_CUTTING: { label: 'Plotter Cutting', description: 'Cost pe oră', unit: 'oră', color: 'text-cyan-700', bg: 'bg-cyan-100' },
};

export function normalizeEquipmentType(value?: string | null): EquipmentType {
  const normalized = String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');

  if (!normalized) return 'DIGITAL_COLOR';
  if (['DIGITAL', 'DIGITAL_COLOR', 'COLOR', 'COLOUR', 'DIGITAL_COLOR_PRINTER'].includes(normalized) || normalized.includes('COLOR')) return 'DIGITAL_COLOR';
  if (['DIGITAL_MONO', 'MONO', 'BW', 'BLACK_AND_WHITE'].includes(normalized) || normalized.includes('MONO')) return 'DIGITAL_MONO';
  if (['UV', 'UV_FLATBED', 'FLATBED'].includes(normalized) || normalized.includes('UV')) return 'UV';
  if (['DTF', 'DIRECT_TO_FILM'].includes(normalized) || normalized.includes('DTF')) return 'DTF';
  if (['SUBLIMATION', 'SUBLIMARE', 'SUBLIMATION_PRINTER'].includes(normalized) || normalized.includes('SUBLIMATION')) return 'SUBLIMATION';
  if (['OFFSET', 'OFFSET_PRESS', 'OFFSET_PRINTER', 'HOURLY', 'HOURLY_RATE', 'HOUR'].includes(normalized) || normalized.includes('HOUR')) return 'OFFSET';
  if (['EMBROIDERY', 'EMBRODERY_MACHINE'].includes(normalized) || normalized.includes('EMBROIDERY')) return 'EMBROIDERY';
  if (['PLOTTER_CUTTING', 'CUTTER', 'PLOTTER', 'LASER_CUTTER', 'CNC'].includes(normalized) || normalized.includes('CUTTING') || normalized.includes('PLOTTER') || normalized.includes('LASER')) return 'PLOTTER_CUTTING';
  if (normalized.includes('LARGE') || normalized.includes('FORMAT')) return 'LARGE_FORMAT';

  return 'PLOTTER_CUTTING';
}

export function isDigitalEquipmentType(value?: string | EquipmentType | null): boolean {
  const normalized = normalizeEquipmentType(value);
  return normalized === 'DIGITAL_COLOR' || normalized === 'DIGITAL_MONO';
}

export function isLargeFormatEquipmentType(value?: string | EquipmentType | null): boolean {
  const normalized = normalizeEquipmentType(value);
  return normalized === 'LARGE_FORMAT' || normalized === 'UV' || normalized === 'DTF' || normalized === 'SUBLIMATION';
}

export function normalizeMaintenanceType(value?: string | null): string {
  const normalized = String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');

  if (!normalized) return 'PREVENTIVE';
  if (['PREVENTIVE', 'PREVENTION', 'PREVENTATIVE'].includes(normalized)) return 'PREVENTIVE';
  if (['CORRECTIVE', 'FIX', 'REPAIR', 'FAULT'].includes(normalized)) return 'CORRECTIVE';
  if (['CALIBRATION', 'CALIBRATE', 'ALIGNMENT'].includes(normalized)) return 'CALIBRATION';
  if (['REPAIR', 'SERVICE', 'MAINTENANCE_REPAIR'].includes(normalized)) return 'REPAIR';
  if (['PART_REPLACEMENT', 'PARTS', 'REPLACEMENT'].includes(normalized)) return 'PART_REPLACEMENT';
  if (['INSPECTION', 'CHECK', 'AUDIT'].includes(normalized)) return 'INSPECTION';

  return 'PREVENTIVE';
}

export function toDbMaintenanceType(value?: string | null):
  | 'PREVENTIVE'
  | 'CORRECTIVE'
  | 'CALIBRATION'
  | 'REPAIR'
  | 'PART_REPLACEMENT'
  | 'INSPECTION' {
  return normalizeMaintenanceType(value) as
    | 'PREVENTIVE'
    | 'CORRECTIVE'
    | 'CALIBRATION'
    | 'REPAIR'
    | 'PART_REPLACEMENT'
    | 'INSPECTION';
}

export interface Machine {
  id: string;
  name: string;
  type: string;
  equipmentType: EquipmentType;
  equipmentTypeCatalogItemId?: string | null;
  equipmentTypeCatalogItem?: { id: string; code: string; kind: 'FAMILY' | 'GROUP' | 'EQUIPMENT_TYPE' } | null;
  status: MachineStatus;

  // Comune
  costPerHour?: number | null;
  speed?: string | null;
  maxWidth?: number | null;
  maxHeight?: number | null;
  operatorCostPerHour?: number | null;
  energyConsumptionKw?: number | null;

  // Large Format
  speedM2PerHour?: number | null;
  inkPerM2?: number | null;
  materialPerM2?: number | null;
  headAmortPerM2?: number | null;
  printerAmortPerM2?: number | null;
  maintCostPerM2?: number | null;

  // Digital
  costClickColor?: number | null;
  costClickBW?: number | null;
  servicePerClick?: number | null;
  maxFormat?: string | null;
  maxGramWeight?: number | null;
  speedPpm?: number | null;
  printMarginsMm?: number | null;
  purchaseCostMdl?: number | null;
  expectedLifetimePages?: number | null;
  electricityCostPerKwh?: number | null;
  speedProfiles?: Array<{ minWeight: number; maxWeight: number; speedPpm: number }> | null;
  maintenanceComponents?: Array<{ name: string; cost: number; expectedLifetimePages: number }> | null;
  tonerConsumables?: Array<{ type: string; cost: number; yieldPages: number }> | null;

  compatibleMaterialIds?: string[] | null;
  maintenanceHistory?: Array<{
    id?: string;
    machineId?: string;
    date?: string | Date;
    type?: string;
    description?: string;
    cost?: number | null;
    technician?: string | null;
    notes?: string | null;
    createdAt?: string | Date;
    updatedAt?: string | Date;
  }>;

  /** Populat de API – obiecte complete pentru badge-uri */
  compatibleMaterials?: { id: string; name: string; unit: string }[];
  compatiblePrintMethodIds?: string[] | null;
  /** Populat de API – obiecte complete pentru badge-uri */ 
  compatiblePrintMethods?: { id: string; name: string; type: string }[];
  description?: string | null;
  notes?: string | null;
  lastMaintenance?: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
  
  // Consumabile asociate echipamentului
  consumables?: EquipmentConsumable[];
}

/** Consumabil folosit de un echipament (vopsea, pulbere, soluție) */
export interface EquipmentConsumable {
  id: string;
  machineId: string;
  materialId: string;
  
  // Consum pe diferite unități
  consumptionPerSqm?: number | null;   // pentru echipamente Large Format
  consumptionPerUnit?: number | null;  // pentru echipamente Digital (per click/pagină)
  consumptionPerJob?: number | null;   // consum fix per job
  
  unit: string; // MaterialUnit
  active: boolean;
  notes?: string | null;
  createdAt: Date;
  updatedAt: Date;
  
  // Relații populate de API
  material?: {
    id: string;
    name: string;
    unit: string;
    stock: number;
    pricePerUnit?: number;
  };
}

/** Calculează costul estimat pe unitate (lei/m², lei/click sau lei/oră) */
export function calcCostPerUnit(m: Machine): number {
  if (m.equipmentType === 'LARGE_FORMAT' || m.equipmentType === 'UV' || m.equipmentType === 'DTF' || m.equipmentType === 'SUBLIMATION') {
    return (
      (m.inkPerM2 ?? 0) +
      (m.materialPerM2 ?? 0) +
      (m.headAmortPerM2 ?? 0) +
      (m.printerAmortPerM2 ?? 0) +
      (m.maintCostPerM2 ?? 0)
    );
  }
  if (m.equipmentType === 'DIGITAL_COLOR' || m.equipmentType === 'DIGITAL_MONO') {
    return (m.costClickColor ?? 0) + (m.servicePerClick ?? 0);
  }
  return m.costPerHour ?? 0;
}

/** Calculează timp estimat în minute */
export function calcEstimatedMinutes(m: Machine, quantity: number): number {
  if ((m.equipmentType === 'LARGE_FORMAT' || m.equipmentType === 'UV' || m.equipmentType === 'DTF' || m.equipmentType === 'SUBLIMATION') && m.speedM2PerHour && m.speedM2PerHour > 0) {
    return Math.ceil((quantity / m.speedM2PerHour) * 60);
  }
  if ((m.equipmentType === 'DIGITAL_COLOR' || m.equipmentType === 'DIGITAL_MONO') && m.speedPpm && m.speedPpm > 0) {
    return Math.ceil(quantity / m.speedPpm);
  }
  // Hourly: quantity = ore
  return Math.ceil(quantity * 60);
}

/** Calculează cost total estimat (lei) */
export function calcEstimatedCost(m: Machine, quantity: number): number {
  const minutes = calcEstimatedMinutes(m, quantity);
  const hours = minutes / 60;

  if (m.equipmentType === 'LARGE_FORMAT' || m.equipmentType === 'UV' || m.equipmentType === 'DTF' || m.equipmentType === 'SUBLIMATION') {
    const materialCost = calcCostPerUnit(m) * quantity;
    const operatorCost = (m.operatorCostPerHour ?? 0) * hours;
    return materialCost + operatorCost;
  }
  if (m.equipmentType === 'DIGITAL_COLOR' || m.equipmentType === 'DIGITAL_MONO') {
    const clickCost = calcCostPerUnit(m) * quantity;
    const operatorCost = (m.operatorCostPerHour ?? 0) * hours;
    return clickCost + operatorCost;
  }
  // Hourly
  const machineCost = (m.costPerHour ?? 0) * hours;
  const operatorCost = (m.operatorCostPerHour ?? 0) * hours;
  const energyCost = (m.energyConsumptionKw ?? 0) * hours * 2.5; // 2.5 lei/kWh
  return machineCost + operatorCost + energyCost;
}

export type CreateMachineInput = Omit<Machine, 'id' | 'createdAt' | 'updatedAt'>;

export type UpdateMachineInput = Partial<Omit<Machine, 'id' | 'createdAt' | 'updatedAt'>>;

export const MACHINE_STATUS_CONFIG: Record<MachineStatus, { label: string; color: string; bg: string; dot: string }> = {
  AVAILABLE:   { label: 'Liber',          color: 'text-green-700',  bg: 'bg-green-100',  dot: 'bg-green-500' },
  BUSY:        { label: 'Ocupat',         color: 'text-yellow-700', bg: 'bg-yellow-100', dot: 'bg-yellow-500' },
  MAINTENANCE: { label: 'În mentenanță', color: 'text-red-700',    bg: 'bg-red-100',    dot: 'bg-red-500' },
};

export const MACHINE_TYPES = [
  { value: 'Digital Color',      label: 'Digital Color',      equipmentType: 'DIGITAL_COLOR'    as EquipmentType, icon: Printer },
  { value: 'Digital Mono',       label: 'Digital Mono',       equipmentType: 'DIGITAL_MONO'     as EquipmentType, icon: PrinterCheck },
  { value: 'UV',                 label: 'UV',                 equipmentType: 'UV'               as EquipmentType, icon: Layers },
  { value: 'Large Format',       label: 'Large Format',       equipmentType: 'LARGE_FORMAT'     as EquipmentType, icon: Printer },
  { value: 'DTF',                label: 'DTF',                equipmentType: 'DTF'              as EquipmentType, icon: Printer },
  { value: 'Sublimation',        label: 'Sublimation',        equipmentType: 'SUBLIMATION'      as EquipmentType, icon: Zap },
  { value: 'Offset',             label: 'Offset',             equipmentType: 'OFFSET'           as EquipmentType, icon: PrinterCheck },
  { value: 'Embroidery',         label: 'Embroidery',         equipmentType: 'EMBROIDERY'       as EquipmentType, icon: Cpu },
  { value: 'Plotter Cutting',    label: 'Plotter Cutting',    equipmentType: 'PLOTTER_CUTTING'  as EquipmentType, icon: Scissors },
] as const;

