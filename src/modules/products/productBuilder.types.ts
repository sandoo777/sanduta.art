import type { Product, ProductType, SaleUnit } from './types';

export interface ProductOption {
  id?: string;
  name: string;
  type: 'dropdown' | 'radio' | 'checkbox' | 'numeric' | 'color';
  required: boolean;
  values: Array<{
    label: string;
    value: string;
    priceModifier?: number;
  }>;
  rules?: Array<{
    condition: string;
    action: string;
  }>;
}

export interface PriceBreak {
  minQuantity: number;
  maxQuantity: number | null;
  pricePerUnit: number;
}

export interface ProductPricing {
  type: 'fixed' | 'per_unit' | 'per_sqm' | 'per_weight' | 'formula' | 'custom';
  basePrice: number;
  priceBreaks?: PriceBreak[];
  formula?: string;
  discounts?: Array<{
    type: 'percentage' | 'fixed';
    value: number;
    minQuantity?: number;
  }>;
}

export interface ProductProduction {
  operations?: Array<{
    name: string;
    machineId?: string;
    timeMinutes: number;
    order: number;
  }>;
  estimatedTime?: number;
  leadTimeDays?: number;
  stockQuantity?: number;
  notes?: string;
}

export interface ProductSEO {
  metaTitle?: string;
  metaDescription?: string;
  ogImage?: string;
}

export interface ProductDimensions {
  width?: number;
  height?: number;
  widthMin?: number;
  widthMax?: number;
  heightMin?: number;
  heightMax?: number;
  unit?: 'mm' | 'cm' | 'm';
  [key: string]: number | string | boolean | null | undefined;
}

export type FullProduct = Omit<Product, 'production' | 'options' | 'pricing'> & {
  descriptionShort?: string | null;
  saleUnit: SaleUnit;
  printMethodId?: string | null;
  materialId?: string | null;
  isOutsourced: boolean;
  pricePerM2?: number | null;
  pricePerUnit?: number | null;
  minOrderQty: number;
  supplierCost?: number | null;
  markup?: number | null;
  options: ProductOption[];
  dimensions?: ProductDimensions;
  compatibleMaterials: string[];
  compatiblePrintMethods: string[];
  compatibleFinishing: string[];
  pricing: ProductPricing;
  production?: ProductProduction | null;
  seo?: ProductSEO;
  images?: Array<{ url: string; alt?: string; isPrimary?: boolean }>;
};

export interface CreateFullProductInput {
  // Basic info
  name: string;
  slug: string;
  sku?: string;
  description?: string;
  descriptionShort?: string;
  type: ProductType;
  saleUnit: SaleUnit;
  categoryId: string;
  active: boolean;
  printMethodId?: string;
  materialId?: string;
  isOutsourced: boolean;
  pricePerM2?: number;
  pricePerUnit?: number;
  minOrderQty: number;
  supplierCost?: number;
  markup?: number;

  // Options & Configuration
  options?: ProductOption[];
  dimensions?: ProductDimensions;
  compatibleMaterials?: string[];
  compatiblePrintMethods?: string[];
  compatibleFinishing?: string[];

  // Pricing
  pricing: ProductPricing;

  // Production
  production?: ProductProduction;

  // SEO
  seo?: ProductSEO;

  // Images
  images?: string[];
}
