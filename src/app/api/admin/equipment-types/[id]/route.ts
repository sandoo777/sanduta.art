import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth-helpers';
import { createErrorResponse, logApiError } from '@/lib/logger';
import {
  archiveEquipmentTypeCatalogItem,
  EquipmentTypeCatalogValidationError,
  updateEquipmentTypeCatalogItem,
} from '@/modules/machines/catalog/equipmentTypeCatalog.server';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { error } = await requireRole(['ADMIN', 'MANAGER']);
    if (error) return error;

    const { id } = await params;
    const body = await request.json();
    const item = await updateEquipmentTypeCatalogItem(id, body);
    return NextResponse.json(item);
  } catch (error) {
    if (error instanceof EquipmentTypeCatalogValidationError) {
      return createErrorResponse(error.message, error.status);
    }
    logApiError('API:Admin:EquipmentTypes:Update', error);
    return createErrorResponse('Failed to update equipment type', 500);
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { error } = await requireRole(['ADMIN']);
    if (error) return error;

    const { id } = await params;
    const item = await archiveEquipmentTypeCatalogItem(id);
    return NextResponse.json(item);
  } catch (error) {
    if (error instanceof EquipmentTypeCatalogValidationError) {
      return createErrorResponse(error.message, error.status);
    }
    logApiError('API:Admin:EquipmentTypes:Archive', error);
    return createErrorResponse('Failed to archive equipment type', 500);
  }
}
