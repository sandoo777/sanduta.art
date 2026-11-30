import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logger, logApiError, createErrorResponse } from '@/lib/logger';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get('q') || '';
    const categoryId = searchParams.get('categoryId');
    const minPrice = searchParams.get('minPrice');
    const maxPrice = searchParams.get('maxPrice');
    const inStock = searchParams.get('inStock');
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '20');
    const skip = (page - 1) * limit;

    logger.info('API:Search', 'Product search', { query, categoryId, minPrice, maxPrice });

    // Build where clause
    const andFilters: Prisma.ProductWhereInput[] = [];

    const where: Prisma.ProductWhereInput = {
      AND: []
    };

    // Text search
    if (query) {
      andFilters.push({
        OR: [
          { name: { contains: query, mode: 'insensitive' } },
          { description: { contains: query, mode: 'insensitive' } },
          { slug: { contains: query, mode: 'insensitive' } },
          { sku: { contains: query, mode: 'insensitive' } }
        ]
      });
    }

    // Category filter
    if (categoryId) {
      andFilters.push({ categoryId });
    }

    // Price range
    if (minPrice || maxPrice) {
      const priceFilter: { gte?: number; lte?: number } = {};
      if (minPrice) priceFilter.gte = parseFloat(minPrice);
      if (maxPrice) priceFilter.lte = parseFloat(maxPrice);
      andFilters.push({ price: priceFilter });
    }

    // Stock filter
    if (inStock === 'true') {
      andFilters.push({
        variants: {
          some: {
            stock: { gt: 0 },
          },
        },
      });
    }

    where.AND = andFilters;

    // Remove empty AND if no filters
    if (andFilters.length === 0) {
      delete where.AND;
    }

    // Execute queries
    const [products, totalCount] = await Promise.all([
      prisma.product.findMany({
        where,
        include: {
          category: {
            select: { id: true, name: true, slug: true }
          }
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' }
      }),
      prisma.product.count({ where })
    ]);

    const totalPages = Math.ceil(totalCount / limit);

    return NextResponse.json({
      products,
      pagination: {
        page,
        limit,
        totalCount,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1
      }
    });
  } catch (error) {
    logApiError('API:Search', error);
    return createErrorResponse('Failed to search products', 500);
  }
}
