import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth-helpers';
import { prisma } from '@/lib/prisma';
import { createErrorResponse, logApiError } from '@/lib/logger';
import { getStockMovementAudit } from '@/lib/stock-movements';

export async function GET(request: NextRequest) {
  try {
    const { error } = await requireRole(['ADMIN', 'MANAGER']);
    if (error) return error;

    const rows = await getStockMovementAudit(prisma as any);

    return NextResponse.json({
      ok: true,
      items: rows,
      differences: rows.filter((item) => item.historyStatus === 'history complete' && item.isDiscrepancy),
      warnings: rows.filter((item) => item.historyStatus === 'history incomplete'),
    });
  } catch (error) {
    logApiError('API:Inventory:Audit', error);
    return createErrorResponse('Auditul inventarului a eșuat', 500);
  }
}
