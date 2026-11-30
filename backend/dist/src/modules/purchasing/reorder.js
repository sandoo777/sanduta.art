"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.evaluateReorderCandidates = evaluateReorderCandidates;
exports.aggregateDraftPoLines = aggregateDraftPoLines;
exports.buildPurchaseOrderTotal = buildPurchaseOrderTotal;
exports.applyPoStatusTransition = applyPoStatusTransition;
function evaluateReorderCandidates(rules, inventoryItems) {
    return rules.flatMap((rule) => {
        if (!rule.enabled)
            return [];
        const inventoryItem = inventoryItems.find((item) => item.materialId === rule.materialId);
        if (!inventoryItem)
            return [];
        const quantity = Number(inventoryItem.quantity ?? 0);
        if (quantity > Number(rule.minThreshold ?? 0))
            return [];
        return [{
                ...rule,
                triggerQuantity: quantity,
                unit: inventoryItem.unit ?? 'unit',
            }];
    });
}
function aggregateDraftPoLines(lines) {
    const map = new Map();
    for (const line of lines) {
        const key = line.materialId;
        const previous = map.get(key);
        const nextQuantity = Number((previous?.quantity ?? 0) + Number(line.quantity ?? 0));
        const unitCost = Number(previous?.unitCost ?? line.unitCost ?? 0);
        map.set(key, {
            materialId: key,
            quantity: nextQuantity,
            unit: line.unit ?? previous?.unit ?? 'unit',
            unitCost,
        });
    }
    return Array.from(map.values());
}
function buildPurchaseOrderTotal(lines) {
    return lines.reduce((sum, line) => {
        const unitCost = Number(line.unitCost ?? 0);
        const quantity = Number(line.quantity ?? 0);
        return sum + (unitCost * quantity);
    }, 0);
}
function applyPoStatusTransition(status, action) {
    const transitions = {
        DRAFT: {
            approve: 'PENDING_APPROVAL',
            cancel: 'CANCELLED',
        },
        PENDING_APPROVAL: {
            send: 'SENT',
            cancel: 'CANCELLED',
        },
        SENT: {
            receive: 'RECEIVED',
            cancel: 'CANCELLED',
        },
        RECEIVED: {},
        CANCELLED: {},
    };
    const nextStatus = transitions[status]?.[action];
    if (!nextStatus) {
        throw new Error('Invalid PO status transition');
    }
    return nextStatus;
}
