import { applyPoStatusTransition, type PurchaseOrderStatus } from '@/modules/purchasing/reorder';
import type { ReceiptCommandIdentity } from '@/modules/purchasing/application/receiptCommandIdentity';

export type PurchaseOrderReceiptLineInput = {
  materialId: string;
  quantity: number | string;
  unit?: string | null;
};

export type PurchaseOrderReceiptInput = {
  purchaseOrderId: string;
  receivedQuantities: PurchaseOrderReceiptLineInput[];
  actorUserId: string;
  commandIdentity?: ReceiptCommandIdentity;
};

export type PurchaseOrderReceiptGateway = {
  findPurchaseOrderForReceipt: (purchaseOrderId: string) => Promise<{
    id: string;
    status: string;
    lines: Array<{ materialId: string; quantity: number; unit?: string | null }>;
  } | null>;
  findExistingMovement: (input: {
    materialId: string;
    purchaseOrderId: string;
    quantity: number;
  }) => Promise<{ id: string } | null>;
  recordReceipt: (input: {
    materialId: string;
    quantity: number;
    unit: string;
    purchaseOrderId: string;
    actorUserId: string;
    idempotencyKey: string;
  }) => Promise<{ id: string; materialId: string; quantity: number } | null>;
  updatePurchaseOrderStatus: (purchaseOrderId: string, data: { status: PurchaseOrderStatus }) => Promise<{ id: string; status: PurchaseOrderStatus } | null>;
  createPurchaseOrderEvent: (data: {
    purchaseOrderId: string;
    eventType: string;
    message: string;
  }) => Promise<{ id: string } | null>;
  lookupReceiptCommand?: (input: {
    purchaseOrderId: string;
    actorUserId: string;
    commandIdentity: ReceiptCommandIdentity;
  }) => Promise<
    | {
        kind: 'replay';
        purchaseOrder: { id: string; status: PurchaseOrderStatus };
        itemsProcessed: number;
      }
    | {
        kind: 'conflict';
        status: number;
        error: string;
      }
    | {
        kind: 'none';
      }
  >;
  executeReceiptCommand?: (input: {
    purchaseOrderId: string;
    actorUserId: string;
    nextStatus: PurchaseOrderStatus;
    validQuantities: Array<{ materialId: string; quantity: number; unit: string }>;
    commandIdentity: ReceiptCommandIdentity;
  }) => Promise<
    | {
        ok: true;
        purchaseOrder: { id: string; status: PurchaseOrderStatus };
        itemsProcessed: number;
        replayed: boolean;
      }
    | {
        ok: false;
        status: number;
        error: string;
      }
  >;
};

export type ReceivePurchaseOrderSuccess = {
  ok: true;
  purchaseOrder: { id: string; status: PurchaseOrderStatus };
  itemsProcessed: number;
  replayed?: boolean;
};

export type ReceivePurchaseOrderFailure = {
  ok: false;
  status: number;
  error: string;
};

export type ReceivePurchaseOrderResult = ReceivePurchaseOrderSuccess | ReceivePurchaseOrderFailure;

function createFailure(status: number, error: string): ReceivePurchaseOrderFailure {
  return { ok: false, status, error };
}

export async function receivePurchaseOrder(
  input: PurchaseOrderReceiptInput,
  gateway: PurchaseOrderReceiptGateway,
): Promise<ReceivePurchaseOrderResult> {
  const purchaseOrderId = String(input.purchaseOrderId ?? '').trim();
  if (!purchaseOrderId) {
    return createFailure(400, 'PO-ul nu a fost găsit');
  }

  const purchaseOrder = await gateway.findPurchaseOrderForReceipt(purchaseOrderId);
  if (!purchaseOrder) {
    return createFailure(404, 'PO-ul nu a fost găsit');
  }

  const validQuantities: Array<{ materialId: string; quantity: number; unit: string }> = [];

  for (const item of input.receivedQuantities ?? []) {
    const materialId = String(item?.materialId ?? '').trim();
    const quantity = Number(item?.quantity ?? 0);

    if (!materialId) {
      continue;
    }

    if (!Number.isFinite(quantity) || quantity <= 0) {
      return createFailure(400, `Cantitatea pentru materialul ${materialId} este invalidă`);
    }

    validQuantities.push({
      materialId,
      quantity,
      unit: String(item?.unit ?? 'unit').trim() || 'unit',
    });
  }

  if (validQuantities.length === 0) {
    return createFailure(400, 'Nu există cantități valide de primit');
  }

  if (gateway.lookupReceiptCommand && input.commandIdentity) {
    const existingCommand = await gateway.lookupReceiptCommand({
      purchaseOrderId,
      actorUserId: input.actorUserId,
      commandIdentity: input.commandIdentity,
    });

    if (existingCommand.kind === 'replay') {
      return {
        ok: true,
        purchaseOrder: existingCommand.purchaseOrder,
        itemsProcessed: existingCommand.itemsProcessed,
        replayed: true,
      };
    }

    if (existingCommand.kind === 'conflict') {
      return createFailure(existingCommand.status, existingCommand.error);
    }
  }

  let nextStatus: PurchaseOrderStatus;
  try {
    nextStatus = applyPoStatusTransition(purchaseOrder.status as PurchaseOrderStatus, 'receive');
  } catch {
    return createFailure(400, 'Invalid PO status transition');
  }

  if (gateway.executeReceiptCommand && input.commandIdentity) {
    const commandResult = await gateway.executeReceiptCommand({
      purchaseOrderId,
      actorUserId: input.actorUserId,
      nextStatus,
      validQuantities,
      commandIdentity: input.commandIdentity,
    });

    if (!commandResult.ok) {
      return createFailure(commandResult.status, commandResult.error);
    }

    return {
      ok: true,
      purchaseOrder: commandResult.purchaseOrder,
      itemsProcessed: commandResult.itemsProcessed,
      replayed: commandResult.replayed,
    };
  }

  for (const item of validQuantities) {
    const movementKey = `po-receipt:${purchaseOrderId}:${item.materialId}:${item.quantity}`;
    const duplicateMovement = await gateway.findExistingMovement({
      materialId: item.materialId,
      purchaseOrderId,
      quantity: item.quantity,
    });

    if (duplicateMovement) {
      continue;
    }

    await gateway.recordReceipt({
      materialId: item.materialId,
      quantity: item.quantity,
      unit: item.unit,
      purchaseOrderId,
      actorUserId: input.actorUserId,
      idempotencyKey: movementKey,
    });
  }

  const updatedPurchaseOrder = await gateway.updatePurchaseOrderStatus(purchaseOrderId, {
    status: nextStatus,
  });

  if (!updatedPurchaseOrder) {
    return createFailure(404, 'PO-ul nu a fost găsit');
  }

  await gateway.createPurchaseOrderEvent({
    purchaseOrderId,
    eventType: 'RECEIVED',
    message: `PO marked as received; inventory updated by ${validQuantities.length} line(s)`,
  });

  return {
    ok: true,
    purchaseOrder: updatedPurchaseOrder,
    itemsProcessed: validQuantities.length,
  };
}
