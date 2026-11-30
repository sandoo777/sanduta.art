// Catalog Domain - Types (Public Product Catalog)

import { Prisma, type Product, type Category } from '@prisma/client';

export type { Product, Category };

export type CatalogProduct = Prisma.ProductGetPayload<{
  include: {
    category: {
      select: {
        id: true;
        name: true;
        slug: true;
      };
    };
  };
}>;

export interface CatalogQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  categoryId?: string;
  categorySlug?: string;
  minPrice?: number;
  maxPrice?: number;
  sortBy?: 'price' | 'name' | 'popular';
  sortOrder?: 'asc' | 'desc';
}

export interface CatalogResponse {
  products: CatalogProduct[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  categories?: Category[];
}

export type CategoryWithProducts = Prisma.CategoryGetPayload<{
  include: {
    products: true;
    children: {
      where: {
        active: true;
      };
      select: {
        id: true;
        name: true;
        slug: true;
      };
    };
    _count: {
      select: {
        products: true;
      };
    };
  };
}>;
