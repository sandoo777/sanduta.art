export type Unit = string;

export type MaterialType =
  | 'SUPORT_FOI'
  | 'SUPORT_ROLA'
  | 'SUPORT_M2'
  | 'CERNEALA'
  | 'CONSUMABIL';

export interface Material {
  id: string;
  sku: string;
  name: string;
  categoryId?: string;
  category?: string | null;
  purchasePrice: number;
  sellPrice: number;
  unit: Unit;
  wastePercent: number;
  compatiblePrintMethods?: string[];
  compatibleMethods?: string[];
  active: boolean;
  materialType?: MaterialType | null;
  width_mm?: number | null;
  height_mm?: number | null;
  area_m2?: number | null;
  formatId?: string | null;
  formatName?: string | null;
  thickness?: number | null;
  gramaj_g?: number | null;
  weight?: number | null;
  thumbnailUrl?: string | null;
  notes?: string | null;
  salePrice?: number;
  salePriceMode?: 'amount' | 'percent';
  purchasePriceFromSupplier?: number | null;
} 