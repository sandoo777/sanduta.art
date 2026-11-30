"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPurchaseOrderReceivingGateway = createPurchaseOrderReceivingGateway;
const prisma_1 = require("@/lib/prisma");
const stock_movements_1 = require("@/lib/stock-movements");
function createPurchaseOrderReceivingGateway(client = prisma_1.prisma) {
    const commandEventType = 'DELEGATED_RECEIVE_COMMAND';
    function parseCommittedReplay(metadata) {
        const value = (metadata ?? {});
        if (value.executionStatus !== 'COMMITTED') {
            return null;
        }
        const result = (value.result ?? {});
        const purchaseOrder = (result.purchaseOrder ?? {});
        const itemsProcessedRaw = Number(result.itemsProcessed ?? 0);
        if (typeof purchaseOrder.id !== 'string' || typeof purchaseOrder.status !== 'string') {
            return null;
        }
        return {
            purchaseOrder: {
                id: purchaseOrder.id,
                status: purchaseOrder.status,
            },
            itemsProcessed: Number.isFinite(itemsProcessedRaw) ? itemsProcessedRaw : 0,
        };
    }
    return {
        async findPurchaseOrderForReceipt(purchaseOrderId) {
            const purchaseOrder = await client.purchaseOrder.findUnique({
                where: { id: purchaseOrderId },
                include: { lines: true },
            });
            if (!purchaseOrder) {
                return null;
            }
            return {
                id: purchaseOrder.id,
                status: purchaseOrder.status,
                lines: purchaseOrder.lines.map((line) => ({
                    materialId: line.materialId,
                    quantity: Number(line.quantity ?? 0),
                    unit: line.unit ?? 'unit',
                })),
            };
        },
        async findExistingMovement({ materialId, purchaseOrderId, quantity }) {
            const key = `po-receipt:${purchaseOrderId}:${materialId}:${quantity}`;
            return client.stockMovement.findFirst({
                where: { idempotencyKey: key },
                select: { id: true },
            });
        },
        async recordReceipt({ materialId, quantity, unit, purchaseOrderId, actorUserId, idempotencyKey }) {
            let result = null;
            await client.$transaction(async (tx) => {
                const movementExisting = await tx.stockMovement?.findFirst?.({
                    where: { idempotencyKey },
                    select: { id: true },
                });
                if (movementExisting) {
                    return;
                }
                await tx.stockMovement.create({
                    data: {
                        materialId,
                        inventoryItemId: null,
                        direction: 'IN',
                        type: 'PURCHASE_RECEIPT',
                        quantity,
                        unit,
                        referenceType: 'purchase_order',
                        referenceId: purchaseOrderId,
                        actorId: actorUserId,
                        note: 'Purchase order receipt',
                        idempotencyKey,
                    },
                });
                const inventoryItem = await tx.inventoryItem.upsert({
                    where: { materialId },
                    update: {
                        quantity: { increment: quantity },
                    },
                    create: {
                        materialId,
                        quantity,
                        unit,
                        costPerUnit: 0,
                    },
                });
                await tx.stockMovement?.updateMany?.({
                    where: { idempotencyKey },
                    data: { inventoryItemId: inventoryItem.id },
                });
                result = inventoryItem;
            });
            return result;
        },
        async updatePurchaseOrderStatus(purchaseOrderId, data) {
            return client.purchaseOrder.update({
                where: { id: purchaseOrderId },
                data,
            });
        },
        async createPurchaseOrderEvent(data) {
            return client.purchaseOrderEvent.create({
                data,
            });
        },
        async lookupReceiptCommand(input) {
            const existing = await client.purchaseOrderEvent.findUnique({
                where: { id: input.commandIdentity.commandId },
                select: {
                    id: true,
                    purchaseOrderId: true,
                    eventType: true,
                    metadata: true,
                },
            });
            if (!existing) {
                return { kind: 'none' };
            }
            if (existing.eventType !== commandEventType) {
                return {
                    kind: 'conflict',
                    status: 409,
                    error: 'Delegated command identifier already exists for another command.',
                };
            }
            const metadata = (existing.metadata ?? {});
            const sameFingerprint = existing.purchaseOrderId === input.purchaseOrderId &&
                metadata.scope === input.commandIdentity.scope &&
                metadata.audience === input.commandIdentity.audience &&
                metadata.method === input.commandIdentity.method &&
                metadata.resourceId === input.commandIdentity.resourceId &&
                metadata.payloadHash === input.commandIdentity.payloadHash &&
                metadata.actorUserId === input.actorUserId;
            if (!sameFingerprint) {
                return {
                    kind: 'conflict',
                    status: 409,
                    error: 'Delegated command identifier was reused with a different payload or resource.',
                };
            }
            const replay = parseCommittedReplay(metadata);
            if (replay) {
                return {
                    kind: 'replay',
                    purchaseOrder: replay.purchaseOrder,
                    itemsProcessed: replay.itemsProcessed,
                };
            }
            return {
                kind: 'conflict',
                status: 409,
                error: 'Delegated command is already in progress.',
            };
        },
        async executeReceiptCommand(input) {
            return client.$transaction(async (tx) => {
                const commandMetadata = {
                    commandId: input.commandIdentity.commandId,
                    scope: input.commandIdentity.scope,
                    audience: input.commandIdentity.audience,
                    method: input.commandIdentity.method,
                    resourceId: input.commandIdentity.resourceId,
                    payloadHash: input.commandIdentity.payloadHash,
                    actorUserId: input.actorUserId,
                    executionStatus: 'PENDING',
                };
                try {
                    await tx.purchaseOrderEvent.create({
                        data: {
                            id: input.commandIdentity.commandId,
                            purchaseOrderId: input.purchaseOrderId,
                            eventType: commandEventType,
                            message: 'Delegated receive command accepted for execution',
                            metadata: commandMetadata,
                        },
                    });
                }
                catch (error) {
                    const prismaError = error;
                    if (prismaError.code !== 'P2002' && prismaError.code !== '23505') {
                        throw error;
                    }
                    const existing = await tx.purchaseOrderEvent.findUnique({
                        where: { id: input.commandIdentity.commandId },
                        select: {
                            id: true,
                            purchaseOrderId: true,
                            eventType: true,
                            metadata: true,
                        },
                    });
                    if (!existing || existing.eventType !== commandEventType) {
                        return {
                            ok: false,
                            status: 409,
                            error: 'Delegated command identifier already exists for another command.',
                        };
                    }
                    const metadata = (existing.metadata ?? {});
                    const sameFingerprint = existing.purchaseOrderId === input.purchaseOrderId &&
                        metadata.scope === input.commandIdentity.scope &&
                        metadata.audience === input.commandIdentity.audience &&
                        metadata.method === input.commandIdentity.method &&
                        metadata.resourceId === input.commandIdentity.resourceId &&
                        metadata.payloadHash === input.commandIdentity.payloadHash &&
                        metadata.actorUserId === input.actorUserId;
                    if (!sameFingerprint) {
                        return {
                            ok: false,
                            status: 409,
                            error: 'Delegated command identifier was reused with a different payload or resource.',
                        };
                    }
                    const replay = parseCommittedReplay(metadata);
                    if (replay) {
                        return {
                            ok: true,
                            purchaseOrder: replay.purchaseOrder,
                            itemsProcessed: replay.itemsProcessed,
                            replayed: true,
                        };
                    }
                    return {
                        ok: false,
                        status: 409,
                        error: 'Delegated command is already in progress.',
                    };
                }
                for (const item of input.validQuantities) {
                    const movementKey = `po-receipt:${input.purchaseOrderId}:${item.materialId}:${item.quantity}:${input.commandIdentity.commandId}`;
                    await (0, stock_movements_1.createStockMovementRecord)({
                        materialId: item.materialId,
                        inventoryItemId: null,
                        direction: 'IN',
                        type: 'PURCHASE_RECEIPT',
                        quantity: item.quantity,
                        unit: item.unit,
                        referenceType: 'purchase_order',
                        referenceId: input.purchaseOrderId,
                        actorId: input.actorUserId,
                        note: 'Purchase order receipt',
                        idempotencyKey: movementKey,
                    }, tx);
                    const inventoryItem = await tx.inventoryItem.upsert({
                        where: { materialId: item.materialId },
                        update: {
                            quantity: { increment: item.quantity },
                        },
                        create: {
                            materialId: item.materialId,
                            quantity: item.quantity,
                            unit: item.unit,
                            costPerUnit: 0,
                        },
                    });
                    await tx.stockMovement.updateMany({
                        where: { idempotencyKey: movementKey },
                        data: { inventoryItemId: inventoryItem.id },
                    });
                }
                const purchaseOrder = await tx.purchaseOrder.update({
                    where: { id: input.purchaseOrderId },
                    data: {
                        status: input.nextStatus,
                    },
                    select: {
                        id: true,
                        status: true,
                    },
                });
                await tx.purchaseOrderEvent.create({
                    data: {
                        purchaseOrderId: input.purchaseOrderId,
                        eventType: 'RECEIVED',
                        message: `PO marked as received; inventory updated by ${input.validQuantities.length} line(s)`,
                        metadata: {
                            commandId: input.commandIdentity.commandId,
                        },
                    },
                });
                await tx.purchaseOrderEvent.update({
                    where: { id: input.commandIdentity.commandId },
                    data: {
                        message: 'Delegated receive command committed',
                        metadata: {
                            ...commandMetadata,
                            executionStatus: 'COMMITTED',
                            committedAt: new Date().toISOString(),
                            result: {
                                purchaseOrder,
                                itemsProcessed: input.validQuantities.length,
                            },
                        },
                    },
                });
                return {
                    ok: true,
                    purchaseOrder: {
                        id: purchaseOrder.id,
                        status: purchaseOrder.status,
                    },
                    itemsProcessed: input.validQuantities.length,
                    replayed: false,
                };
            });
        },
    };
}
