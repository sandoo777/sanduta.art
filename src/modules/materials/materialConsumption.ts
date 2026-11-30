/**
 * Material consumption calculation for production jobs.
 * Used when a production job transitions to COMPLETED status.
 */

import { MaterialUnit } from "@prisma/client";

// ── Types ────────────────────────────────────────────────────────────────────

export interface MaterialForConsumption {
  id: string;
  name: string;
  active: boolean;
  consumptionType: "AREA_BASED" | "DIRECT";
  unit: string; // MaterialUnit value (liter, ml, gram, kg, unit, m2, meter, pcs)
  wastePercent: number;
  salePrice?: number | null;
  costPerUnit?: number | null;
  pricePerSqm?: number | null;
  pricePerMeter?: number | null;
  pricePerUnit?: number | null;
  stock: number;
}

export interface JobForConsumption {
  id: string;
  quantity: number | null;
  colorMode?: "MONO" | "CMYK" | "CMYK_WHITE" | "CMYK_WHITE_VARNISH" | "SPOT";
  colorChannels?: number | null;
}

export interface MaterialConsumptionResult {
  usageUnit: MaterialUnit;
  quantity: number;
  colorModeFactor: number;
  wastePercent: number;
  totalUsed: number;
  unitPrice: number;
  totalCost: number;
}

// ── Error ────────────────────────────────────────────────────────────────────

export class MaterialConsumptionError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "MaterialConsumptionError";
    this.status = status;
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Determines the billing/measurement unit for a material based on its consumption type.
 * For DIRECT: uses the material's unit field directly.
 * For AREA_BASED: resolves based on available price fields.
 */
function resolveUsageUnit(material: MaterialForConsumption): MaterialUnit {
  if (material.consumptionType === "DIRECT") {
    const unitValue = material.unit as MaterialUnit | string;
    if (Object.values(MaterialUnit).includes(unitValue as MaterialUnit)) {
      return unitValue as MaterialUnit;
    }
    return MaterialUnit.unit;
  }

  // AREA_BASED: resolve by price fields with compatibility for older data contracts.
  if (material.pricePerSqm != null) return MaterialUnit.m2;
  if (material.pricePerMeter != null) return MaterialUnit.meter;
  if (material.salePrice != null && material.unit === String(MaterialUnit.m2)) return MaterialUnit.m2;
  if (material.salePrice != null && material.unit === String(MaterialUnit.meter)) return MaterialUnit.meter;
  return MaterialUnit.unit;
}

/**
 * Resolves the unit price for a material given its resolved usage unit.
 */
function resolveUnitPrice(material: MaterialForConsumption, usageUnit: MaterialUnit): number {
  const directPrice = material.pricePerUnit ?? material.costPerUnit ?? material.salePrice ?? null;

  if (material.consumptionType === "DIRECT") {
    if (directPrice == null) {
      throw new MaterialConsumptionError(
        `Materialul "${material.name}" nu are prețul per unitate setat`,
        400
      );
    }
    return directPrice;
  }

  if (usageUnit === MaterialUnit.m2) {
    const m2Price = material.pricePerSqm ?? material.salePrice ?? null;
    if (m2Price == null) {
      throw new MaterialConsumptionError(
        `Materialul "${material.name}" nu are prețul per m² setat`,
        400
      );
    }
    return m2Price;
  }

  if (usageUnit === MaterialUnit.meter) {
    const meterPrice = material.pricePerMeter ?? material.salePrice ?? null;
    if (meterPrice == null) {
      throw new MaterialConsumptionError(
        `Materialul "${material.name}" nu are prețul per metru liniar setat`,
        400
      );
    }
    return meterPrice;
  }

  // unit / pcs and other unit types
  if (directPrice == null) {
    throw new MaterialConsumptionError(
      `Materialul "${material.name}" nu are prețul per unitate setat`,
      400
    );
  }
  return directPrice;
}

function resolveColorModeFactor(job: JobForConsumption, material: MaterialForConsumption): number {
  if (material.consumptionType !== "DIRECT") {
    return 1;
  }

  const materialName = material.name.toLowerCase();
  const isInkLike = /(ink|cerneal|toner|vopsea)/.test(materialName);
  if (!isInkLike) {
    return 1;
  }

  switch (job.colorMode) {
    case "MONO":
      return 0.5;
    case "CMYK_WHITE":
      return 1.3;
    case "CMYK_WHITE_VARNISH":
      return 1.5;
    case "SPOT": {
      const channels = Number(job.colorChannels ?? 1);
      return channels > 0 ? channels : 1;
    }
    default:
      return 1;
  }
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Calculates the material consumption for a production job.
 * Does NOT write anything to the database — call site is responsible for
 * creating the MaterialUsage record inside a transaction.
 *
 * @throws MaterialConsumptionError with an appropriate HTTP status code
 */
export function calculateFormatAreaSqm(widthMm: number, heightMm: number): number {
  if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm) || widthMm <= 0 || heightMm <= 0) {
    throw new MaterialConsumptionError('Format dimensions must be positive numbers');
  }

  return (widthMm * heightMm) / 1_000_000;
}

export function calculateFormatConsumption(widthMm: number, heightMm: number, wastePercent: number): number {
  const areaSqm = calculateFormatAreaSqm(widthMm, heightMm);
  const effectiveWaste = Number.isFinite(wastePercent) ? Math.min(Math.max(wastePercent, 0), 100) : 0;
  return areaSqm * (1 + effectiveWaste / 100);
}

export function calculateMaterialUsage(
  job: JobForConsumption,
  material: MaterialForConsumption
): MaterialConsumptionResult {
  if (!material.active) {
    throw new MaterialConsumptionError(
      `Materialul "${material.name}" este inactiv`,
      409
    );
  }

  const baseQuantity = job.quantity != null ? Number(job.quantity) : null;
  if (!baseQuantity || baseQuantity <= 0) {
    throw new MaterialConsumptionError(
      "Jobul trebuie să aibă o cantitate specificată (suprafață / metri / bucăți) pentru calculul consumului",
      400
    );
  }

  const usageUnit = resolveUsageUnit(material);
  const unitPrice = resolveUnitPrice(material, usageUnit);
  const colorModeFactor = resolveColorModeFactor(job, material);

  const wastePercent = material.wastePercent ?? 0;
  const totalUsed = baseQuantity * colorModeFactor * (1 + wastePercent / 100);
  const totalCost = totalUsed * unitPrice;

  return {
    usageUnit,
    quantity: baseQuantity,
    colorModeFactor,
    wastePercent,
    totalUsed,
    unitPrice,
    totalCost,
  };
}
