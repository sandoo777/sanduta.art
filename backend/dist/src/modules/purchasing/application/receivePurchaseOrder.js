"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.receivePurchaseOrder = receivePurchaseOrder;
const reorder_1 = require("@/modules/purchasing/reorder");
function createFailure(status, error) {
    return { ok: false, status, error };
}
async function receivePurchaseOrder(input, gateway) {
    const purchaseOrderId = String(input.purchaseOrderId ?? '').trim();
    if (!purchaseOrderId) {
        return createFailure(400, 'PO-ul nu a fost găsit');
    }
    const purchaseOrder = await gateway.findPurchaseOrderForReceipt(purchaseOrderId);
    if (!purchaseOrder) {
        return createFailure(404, 'PO-ul nu a fost găsit');
    }
    const validQuantities = [];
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
    let nextStatus;
    try {
        nextStatus = (0, reorder_1.applyPoStatusTransition)(purchaseOrder.status, 'receive');
    }
    catch {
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
