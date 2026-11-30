import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth-helpers';
import { prisma } from '@/lib/prisma';
import { createErrorResponse, logApiError, logger } from '@/lib/logger';
import { consumeMaterialForProductionJob } from '@/modules/materials/application/consumeMaterialForProductionJob';
import { createProductionJobConsumptionGateway } from '@/modules/materials/infrastructure/prismaProductionJobConsumptionGateway';
import {
  consumeMaterialFromBackend,
  isMaterialsConsumptionBackendDelegationEnabled,
} from '@/modules/materials/infrastructure/materialConsumptionBackendClient';

const asNumber = (value: unknown) => {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  let jobId: string | null = null;

  try {
    const resolvedParams = await params;
    jobId = resolvedParams.jobId;
    const { user, error } = await requireRole(['ADMIN', 'MANAGER', 'OPERATOR']);
    if (error) return error;

    const body = await request.json().catch(() => ({}));
    const materialId = typeof body.materialId === 'string' ? body.materialId : null;
    const formatId = body.formatId && typeof body.formatId === 'string' ? body.formatId : null;
    const widthMm = asNumber(body.width_mm);
    const heightMm = asNumber(body.height_mm);
    const lengthMm = asNumber(body.length_mm);
    const requestedQuantity = asNumber(body.quantity);
    const requestedUnit = typeof body.unit === 'string' ? body.unit : null;

    if (!materialId) {
      return createErrorResponse('Material ID este obligatoriu', 400);
    }
    const resolvedMaterialId = materialId;

    if (!jobId) {
      return createErrorResponse('Job ID este obligatoriu', 400);
    }
    const resolvedJobId = jobId;

    if (requestedQuantity !== null && requestedQuantity <= 0) {
      return createErrorResponse('Cantitatea trebuie să fie pozitivă', 400);
    }

    if (isMaterialsConsumptionBackendDelegationEnabled()) {
      const backendResult = await consumeMaterialFromBackend({
        jobId: resolvedJobId,
        materialId: resolvedMaterialId,
        formatId,
        width_mm: widthMm,
        height_mm: heightMm,
        length_mm: lengthMm,
        quantity: requestedQuantity,
        unit: requestedUnit,
        actorUserId: user.id,
        actorEmail: user.email ?? undefined,
        actorRole: user.role ?? undefined,
      });

      if (!backendResult.ok) {
        if (backendResult.status === 409 && backendResult.payload && typeof backendResult.payload === 'object') {
          return NextResponse.json(backendResult.payload, { status: 409 });
        }

        return createErrorResponse(backendResult.error, backendResult.status || 503);
      }

      return NextResponse.json(backendResult, { status: 201 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const gateway = createProductionJobConsumptionGateway(tx);
      return consumeMaterialForProductionJob(
        {
          jobId: resolvedJobId,
          materialId: resolvedMaterialId,
          formatId: formatId ?? undefined,
          width_mm: widthMm,
          height_mm: heightMm,
          length_mm: lengthMm,
          quantity: requestedQuantity,
          unit: requestedUnit ?? undefined,
          actorUserId: user.id,
        },
        gateway,
      );
    });

    if (!result.ok) {
      if (result.status === 409) {
        return NextResponse.json(result.payload, { status: 409 });
      }

      return createErrorResponse(result.payload.errors[0]?.message ?? 'Eroare la consumul materialului', result.status);
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    logger.error('API:Jobs:ConsumeMaterial', 'Failed to consume material', { error, jobId });

    if (error instanceof Error && error.message === 'Material not found') {
      return createErrorResponse('Materialul nu a fost găsit', 404);
    }

    if (error instanceof Error && error.message === 'Job not found') {
      return createErrorResponse('Job-ul nu a fost găsit', 404);
    }

    if (error instanceof Error && error.message === 'Format not found') {
      return createErrorResponse('Formatul nu a fost găsit', 404);
    }

    if (error instanceof Error && /obligatorie|positive|must be/i.test(error.message)) {
      return createErrorResponse(error.message, 400);
    }

    logApiError('API:Jobs:ConsumeMaterial', error);
    return createErrorResponse('Eroare la consumul materialului', 500);
  }
}
