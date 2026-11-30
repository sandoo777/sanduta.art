import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth-helpers';
import { prisma } from '@/lib/prisma';
import { createErrorResponse, logApiError, logger } from '@/lib/logger';
import { createStockMovementRecord } from '@/lib/stock-movements';
import { isPurchaseOrderReceivingBackendDelegationEnabled, receivePurchaseOrderFromBackend } from '@/modules/purchasing/infrastructure/purchaseOrderReceivingBackendClient';
import { applyPoStatusTransition } from '@/modules/purchasing/reorder';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await requireRole(['ADMIN', 'MANAGER', 'OPERATOR']);
    if (authResult.error) return authResult.error;

    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const receivedQuantities = Array.isArray(body.receivedQuantities) ? body.receivedQuantities : [];

    if (isPurchaseOrderReceivingBackendDelegationEnabled()) {
      const backendResult = await receivePurchaseOrderFromBackend({
        purchaseOrderId: id,
        receivedQuantities,
        actorUserId: authResult.user.id,
        actorEmail: authResult.user.email,
        actorRole: authResult.user.role,
      });

      if (!backendResult.ok) {
        return NextResponse.json({ error: backendResult.error }, { status: backendResult.status || 503 });
      }

      return NextResponse.json({ ok: true, item: backendResult.item });
    }

    const po = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: { lines: true },
    });

    if (!po) {
      return createErrorResponse('PO-ul nu a fost găsit', 404);
    }

    for (const item of receivedQuantities as Array<{ materialId: string; quantity: number }>) {
      const quantity = Number(item.quantity ?? 0);
      if (!item.materialId || !Number.isFinite(quantity) || quantity <= 0) {
        continue;
      }

      await prisma.$transaction(async (tx) => {
        const movementKey = `po-receipt:${id}:${item.materialId}:${quantity}`;

        await createStockMovementRecord(
          {
            materialId: item.materialId,
            inventoryItemId: null,
            direction: 'IN',
            type: 'PURCHASE_RECEIPT',
            quantity,
            unit: 'unit',
            referenceType: 'purchase_order',
            referenceId: id,
            actorId: 'system',
            note: 'Purchase order receipt',
            idempotencyKey: movementKey,
          },
          tx as any
        );

        const inventoryItem = await (tx as any).inventoryItem.upsert({
          where: { materialId: item.materialId },
          update: {
            quantity: { increment: quantity },
          },
          create: {
            materialId: item.materialId,
            quantity,
            unit: 'unit',
            costPerUnit: 0,
          },
        });

        await (tx as any).stockMovement?.updateMany?.({
          where: { idempotencyKey: movementKey },
          data: { inventoryItemId: inventoryItem.id },
        });
      });
    }

    const updated = await prisma.purchaseOrder.update({
      where: { id },
      data: {
        status: applyPoStatusTransition(po.status as any, 'receive'),
      },
    });

    await prisma.purchaseOrderEvent.create({
      data: {
        purchaseOrderId: id,
        eventType: 'RECEIVED',
        message: `PO marked as received; inventory updated by ${receivedQuantities.length} line(s)`,
      },
    });

    return NextResponse.json({ ok: true, item: updated });
  } catch (error) {
    logger.error('API:PurchaseOrders:Receive', 'Failed to receive PO', { error });
    logApiError('API:PurchaseOrders:Receive', error);
    return createErrorResponse('Eroare la confirmarea primirii comenzii', 500);
  }
}
