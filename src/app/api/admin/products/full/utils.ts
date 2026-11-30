import type {
  ProductImage,
  ProductMaterial,
  ProductPrintMethod,
  ProductFinishing,
} from '@prisma/client';
import type {
  ProductOption,
  ProductPricing,
  ProductProduction,
  ProductDimensions,
  ProductSEO,
} from '@/modules/products/productBuilder.types';

interface PrismaFullProduct {
  id: string;
  price: unknown;
  saleUnit: string;
  printMethodId: string | null;
  materialId: string | null;
  isOutsourced: boolean | null;
  pricePerM2: unknown;
  pricePerUnit: unknown;
  minOrderQty: number | null;
  metaTitle: string | null;
  metaDescription: string | null;
  ogImage: string | null;
  images?: ProductImage[];
  materials?: Array<ProductMaterial & { material?: unknown }>;
  printMethods?: Array<ProductPrintMethod & { printMethod?: unknown }>;
  finishing?: Array<ProductFinishing & { finishing?: unknown }>;
  options?: unknown;
  pricing?: unknown;
  dimensions?: unknown;
  production?: unknown;
  [key: string]: unknown;
}

export function serializeFullProduct(product: PrismaFullProduct | null) {
  if (!product) {
    return null;
  }

  const {
    materials = [],
    printMethods = [],
    finishing = [],
    ...rest
  } = product;

  const pricing = (product.pricing ?? {
    type: 'fixed',
    basePrice: Number(product.price ?? 0),
    priceBreaks: [],
  }) as ProductPricing;
  const pricingObj = (product.pricing ?? null) as Record<string, unknown> | null;
  const supplierCost = pricingObj && typeof pricingObj.supplierCost === 'number'
    ? Number(pricingObj.supplierCost)
    : null;
  const markup = pricingObj && typeof pricingObj.markup === 'number'
    ? Number(pricingObj.markup)
    : null;

  const options = (product.options ?? []) as ProductOption[];
  const dimensions = (product.dimensions ?? undefined) as ProductDimensions | undefined;
  const production = (product.production ?? undefined) as ProductProduction | undefined;

  const seo: ProductSEO | undefined =
    product.metaTitle || product.metaDescription || product.ogImage
      ? {
          metaTitle: product.metaTitle ?? undefined,
          metaDescription: product.metaDescription ?? undefined,
          ogImage: product.ogImage ?? undefined,
        }
      : undefined;

  return {
    ...rest,
    saleUnit: product.saleUnit,
    printMethodId: product.printMethodId ?? null,
    materialId: product.materialId ?? null,
    isOutsourced: Boolean(product.isOutsourced),
    pricePerM2: product.pricePerM2 !== null && product.pricePerM2 !== undefined ? Number(product.pricePerM2) : null,
    pricePerUnit: product.pricePerUnit !== null && product.pricePerUnit !== undefined ? Number(product.pricePerUnit) : null,
    minOrderQty: product.minOrderQty ?? 1,
    supplierCost,
    markup,
    options,
    dimensions,
    pricing,
    production,
    seo,
    compatibleMaterials: materials.map((item) => item.materialId),
    compatiblePrintMethods: printMethods.map((item) => item.printMethodId),
    compatibleFinishing: finishing.map((item) => item.finishingId),
  };
}
