// Products Domain - Types

import { Product, Category, ProductVariant, Prisma } from '@prisma/client';

export type { Product, Category, ProductVariant };

// ═══════════════════════════════════════════════════════════════════════════
// DOMAIN ENTITIES
// ═══════════════════════════════════════════════════════════════════════════

export interface ProductWithRelations extends Product {
  category?: Category | null;
  variants?: ProductVariant[];
  _count?: {
    variants: number;
    orderItems: number;
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// DTOs
// ═══════════════════════════════════════════════════════════════════════════

export interface CreateProductDTO {
  name: string;
  description?: string | null;
  sku?: string | null;
  price: string | number;
  categoryId: string;
  images?: string[];
  stock?: number;
  active?: boolean;
  productionTime?: number;
  variants?: CreateVariantDTO[];
}

export interface CreateVariantDTO {
  name: string;
  sku?: string | null;
  price: string | number;
  stock?: number | null;
}

export interface UpdateProductDTO {
  name?: string;
  description?: string | null;
  sku?: string | null;
  price?: string | number;
  categoryId?: string | null;
  images?: string[];
  stock?: number | null;
  active?: boolean;
  productionTime?: number | null;
}

// ═══════════════════════════════════════════════════════════════════════════
// QUERY PARAMS
// ═══════════════════════════════════════════════════════════════════════════

export interface ProductsQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  categoryId?: string;
  active?: boolean;
  sortBy?: 'name' | 'price' | 'createdAt' | 'stock';
  sortOrder?: 'asc' | 'desc';
}

// ═══════════════════════════════════════════════════════════════════════════
// SERVICE RESPONSES
// ═══════════════════════════════════════════════════════════════════════════

export interface ProductsListResponse {
  products: ProductWithRelations[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface ProductServiceResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}
