import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth-helpers';
import { createErrorResponse, logApiError } from '@/lib/logger';
import {
  archiveEquipmentTypeCatalogItem,
  createEquipmentTypeCatalogItem,
  EquipmentTypeCatalogValidationError,
  importInitialEquipmentTypeCatalog,
  listEquipmentTypeCatalog,
} from '@/modules/machines/catalog/equipmentTypeCatalog.server';

export async function GET() {
  try {
    const { error } = await requireRole(['ADMIN', 'MANAGER']);
    if (error) return error;

    return NextResponse.json(await listEquipmentTypeCatalog());
  } catch (error) {
    logApiError('API:Admin:EquipmentTypes', error);
    return createErrorResponse('Failed to fetch equipment types', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { error } = await requireRole(['ADMIN', 'MANAGER']);
    if (error) return error;

    const body = await request.json();
    const item = await createEquipmentTypeCatalogItem(body);
    return NextResponse.json(item, { status: 201 });
  } catch (error) {
    if (error instanceof EquipmentTypeCatalogValidationError) {
      return createErrorResponse(error.message, error.status);
    }
    logApiError('API:Admin:EquipmentTypes', error);
    return createErrorResponse('Failed to create equipment type', 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { error } = await requireRole(['ADMIN']);
    if (error) return error;

    const body = await request.json();
    if (body?.action !== 'import_initial') {
      return createErrorResponse('Unsupported action', 400);
    }

    const result = await importInitialEquipmentTypeCatalog();
    return NextResponse.json(result);
  } catch (error) {
    logApiError('API:Admin:EquipmentTypes:Import', error);
    return createErrorResponse('Failed to import equipment types', 500);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { error } = await requireRole(['ADMIN']);
    if (error) return error;

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return createErrorResponse('id is required', 400);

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
