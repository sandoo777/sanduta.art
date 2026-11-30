import type { Product } from '@prisma/client';
import type { ConfiguratorProduct, ConfiguratorOption } from '../../modules/configurator/types';
import type { ProductType } from '../../modules/products/types';
import type { ProductOption, ProductPricing, ProductProduction, ProductDimensions, ProductSEO, PriceBreak } from '../../modules/products/productBuilder.types';

const PLACEHOLDER_IMAGE = '/placeholder-product.svg';

type ProductConfiguratorRecord = {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
  descriptionShort?: string | null;
  type?: string | null;
  active: boolean;
  price?: number | string | { toString(): string } | null;
  pricing?: string | Record<string, unknown> | null;
  options?: unknown;
  metaTitle?: string | null;
  metaDescription?: string | null;
  ogImage?: string | null;
  images?: Array<{ id?: string; url?: string | null }> | null;
  materials?: Array<{
    id?: string;
    material?: {
      id?: string;
      name?: string | null;
      unit?: string | null;
      salePrice?: number | string | null;
      purchasePrice?: number | string | null;
      colorName?: string | null;
      colorCode?: string | null;
      thumbnailUrl?: string | null;
      macroTextureUrl?: string | null;
      notes?: string | null;
    } | null;
    priceModifier?: number | string | null;
  }>;
  printMethods?: Array<{
    id?: string;
    printMethod?: {
      id?: string;
      name?: string | null;
      type?: string | null;
      costPerM2?: number | string | null;
      costPerSheet?: number | string | null;
      maxWidth?: number | null;
      maxHeight?: number | null;
      materialIds?: string[] | null;
    } | null;
  }>;
  finishing?: Array<{
    id?: string;
    finishing?: {
      id?: string;
      name?: string | null;
      costFix?: number | string | null;
      costPerUnit?: number | string | null;
      costPerM2?: number | string | null;
      compatibleMaterialIds?: string[] | null;
      compatiblePrintMethodIds?: string[] | null;
    } | null;
    priceModifier?: number | string | null;
  }>;
  dimensions?: unknown;
  production?: unknown;
};

function ensureArray<T>(value: unknown): T[] {
  if (!value) {
    return [];
  }

  if (Array.isArray(value)) {
    return value as T[];
  }

  return [];
}

function sanitizePricing(product: Product | ProductConfiguratorRecord): ProductPricing {
  const basePrice = typeof product.price === 'object' ? Number(product.price) : Number(product.price ?? 0);
  const fallback: ProductPricing = {
    type: 'fixed',
    basePrice,
    priceBreaks: [],
  };

  if (!product.pricing) {
    return fallback;
  }

  try {
    const parsedUnknown: unknown = typeof product.pricing === 'string'
      ? JSON.parse(product.pricing)
      : product.pricing;

    if (!parsedUnknown || typeof parsedUnknown !== 'object') {
      return fallback;
    }

    const parsed = parsedUnknown as Partial<ProductPricing> & { priceBreaks?: unknown };
    const parsedPriceBreaks = ensureArray<Partial<PriceBreak>>(parsed.priceBreaks);

    return {
      type: parsed.type ?? fallback.type,
      basePrice: Number(parsed.basePrice ?? fallback.basePrice),
      priceBreaks: parsedPriceBreaks.map((pb) => ({
        minQuantity: Number(pb.minQuantity ?? 1),
        maxQuantity: pb.maxQuantity ?? null,
        pricePerUnit: Number(pb.pricePerUnit ?? fallback.basePrice),
      })),
      formula: parsed.formula,
      discounts: parsed.discounts,
    };
  } catch (error) {
    console.warn('Failed to parse pricing payload', error);
    return fallback;
  }
}

function parseJsonField<T>(value?: unknown): T | undefined {
  if (!value) {
    return undefined;
  }

  try {
    if (typeof value === 'string') {
      return JSON.parse(value) as T;
    }

    return value as T;
  } catch (error) {
    console.warn('Failed to parse JSON field', error);
    return undefined;
  }
}

function sanitizeOptions(product: Product | ProductConfiguratorRecord): ConfiguratorOption[] {
  const rawOptions = ensureArray<ProductOption>(product.options);

  return rawOptions.map((option, index) => ({
    id: option.id ?? `${product.id}-option-${index}`,
    name: option.name,
    type: option.type,
    required: option.required,
    values: option.values.map((value, valueIndex) => ({
      id: `${option.id ?? `${product.id}-option-${index}`}-value-${valueIndex}`,
      ...value,
    })),
    rules: option.rules,
  }));
}

function parseJsonNotes<T>(payload?: string | null): T | undefined {
  if (!payload) {
    return undefined;
  }

  const trimmed = payload.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return undefined;
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch (error) {
    console.warn('Unable to parse notes payload as JSON', error);
    return undefined;
  }
}

function toNumber(value?: number | string | { toString(): string } | null) {
  if (value == null) {
    return undefined;
  }

  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

export function mapProductToConfigurator(product: ProductConfiguratorRecord): ConfiguratorProduct {
  if (!product.active) {
    throw new Error('Product is inactive');
  }

  const pricing = sanitizePricing(product);
  const options = sanitizeOptions(product);

  const materials = (product.materials ?? [])
    .map((entry) => {
      if (!entry.material) {
        return undefined;
      }

      const constraints = parseJsonNotes<{ maxWidth?: number; maxHeight?: number; minWidth?: number; minHeight?: number; unit?: 'mm' | 'cm' | 'm'; }>(entry.material.notes ?? undefined);

      return {
        id: entry.material.id ?? '',
        name: entry.material.name ?? 'Unnamed material',
        unit: entry.material.unit ?? 'unit',
        costPerUnit: Number(entry.material.salePrice ?? entry.material.purchasePrice ?? 0),
        colorName: entry.material.colorName ?? null,
        colorCode: entry.material.colorCode ?? null,
        thumbnailUrl: entry.material.thumbnailUrl ?? null,
        thumbnailImage: entry.material.thumbnailUrl ?? null,
        macroTextureUrl: entry.material.macroTextureUrl ?? null,
        macroTextureImage: entry.material.macroTextureUrl ?? null,
        priceModifier: toNumber(entry.priceModifier ?? undefined),
        notes: entry.material.notes ?? null,
        constraints: constraints
          ? {
              maxWidth: constraints.maxWidth,
              maxHeight: constraints.maxHeight,
              minWidth: constraints.minWidth,
              minHeight: constraints.minHeight,
              unit: constraints.unit,
            }
          : undefined,
      };
    })
    .filter((material): material is NonNullable<typeof material> => material !== undefined && Boolean(material.id));

  const printMethods = (product.printMethods ?? [])
    .map((entry) => {
      if (!entry.printMethod) {
        return undefined;
      }

      return {
        id: entry.printMethod.id ?? '',
        name: entry.printMethod.name ?? 'Unnamed print method',
        type: entry.printMethod.type ?? 'standard',
        costPerM2: entry.printMethod.costPerM2 ? Number(entry.printMethod.costPerM2) : null,
        costPerSheet: entry.printMethod.costPerSheet ? Number(entry.printMethod.costPerSheet) : null,
        maxWidth: entry.printMethod.maxWidth ?? null,
        maxHeight: entry.printMethod.maxHeight ?? null,
        materialIds: entry.printMethod.materialIds ?? [],
      };
    })
    .filter((method): method is NonNullable<typeof method> => method !== undefined && Boolean(method.id));

  const finishing = (product.finishing ?? [])
    .map((entry) => {
      if (!entry.finishing) {
        return undefined;
      }

      return {
        id: entry.finishing.id ?? '',
        name: entry.finishing.name ?? 'Unnamed finishing',
        costFix: entry.finishing.costFix ? Number(entry.finishing.costFix) : null,
        costPerUnit: entry.finishing.costPerUnit ? Number(entry.finishing.costPerUnit) : null,
        costPerM2: entry.finishing.costPerM2 ? Number(entry.finishing.costPerM2) : null,
        priceModifier: toNumber(entry.priceModifier ?? undefined) ?? 0,
        compatibleMaterialIds: entry.finishing.compatibleMaterialIds ?? [],
        compatiblePrintMethodIds: entry.finishing.compatiblePrintMethodIds ?? [],
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== undefined && Boolean(item.id));

  const production = parseJsonField<ProductProduction>(product.production);

  const dimensions = parseJsonField<ProductDimensions>(product.dimensions);

  const seo = product.metaTitle || product.metaDescription || product.ogImage
    ? ({
        metaTitle: product.metaTitle ?? undefined,
        metaDescription: product.metaDescription ?? undefined,
        ogImage: product.ogImage ?? undefined,
      } satisfies ProductSEO)
    : undefined;

  const images = (product.images ?? [])
    .map((image) => image.url ?? '')
    .filter((image): image is string => Boolean(image));
  const defaultImage = images[0] ?? PLACEHOLDER_IMAGE;

  const defaults = {
    materialId: materials[0]?.id,
    printMethodId: printMethods[0]?.id,
    finishingIds: finishing.map((item) => item.id).filter((id): id is string => Boolean(id)),
    optionValues: options.reduce<Record<string, string | string[]>>((acc, option) => {
      if (option.type === 'checkbox') {
        acc[option.id] = [];
      } else if (option.values.length > 0) {
        acc[option.id] = option.values[0].value;
      }
      return acc;
    }, {}),
    quantity: 1,
  };

  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    description: product.description,
    descriptionShort: product.descriptionShort,
    type: (product.type ?? 'STANDARD') as ProductType,
    active: product.active,
    options,
    materials,
    printMethods,
    finishing,
    pricing,
    production,
    dimensions,
    seo,
    images,
    defaultImage,
    defaults,
  };
}
