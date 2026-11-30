import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth-helpers';
import { prisma } from '@/lib/prisma';
import { logger, logApiError, createErrorResponse } from '@/lib/logger';

export async function GET(request: NextRequest) {
  try {
    const { user, error } = await requireRole(['ADMIN', 'MANAGER']);
    if (error) return error;

    const { searchParams } = new URL(request.url);
    const threshold = parseInt(searchParams.get('threshold') || '10');

    logger.info('API:Inventory', 'Fetching low stock', { userId: user.id, threshold });

    // Inventory stock is tracked on materials.
    const materials = await prisma.material.findMany({
      where: {
        stock: {
          lte: threshold
        }
      },
      include: {
        category: {
          select: {
            id: true,
            name: true
          }
        }
      },
      orderBy: {
        stock: 'asc'
      }
    });

    // Calculate additional metrics
    const enrichedMaterials = materials.map(material => {
      const outOfStock = material.stock === 0;
      const critical = material.stock > 0 && material.stock <= 5;

      return {
        id: material.id,
        name: material.name,
        sku: material.sku,
        stock: material.stock,
        price: material.salePrice,
        category: material.category,
        totalOrders: 0,
        status: outOfStock ? 'OUT_OF_STOCK' : critical ? 'CRITICAL' : 'LOW_STOCK',
        lastUpdated: material.updatedAt
      };
    });

    // Summary statistics
    const summary = {
      total: enrichedMaterials.length,
      outOfStock: enrichedMaterials.filter(p => p.status === 'OUT_OF_STOCK').length,
      critical: enrichedMaterials.filter(p => p.status === 'CRITICAL').length,
      lowStock: enrichedMaterials.filter(p => p.status === 'LOW_STOCK').length
    };

    return NextResponse.json({
      products: enrichedMaterials,
      summary,
      threshold
    });
  } catch (error) {
    logApiError('API:Inventory', error);
    return createErrorResponse('Failed to fetch low stock products', 500);
  }
}
