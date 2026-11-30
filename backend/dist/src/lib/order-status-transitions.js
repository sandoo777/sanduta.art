"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ORDER_TRANSITIONS = void 0;
exports.canTransitionOrderStatus = canTransitionOrderStatus;
exports.applyOrderStatusTransition = applyOrderStatusTransition;
const client_1 = require("@prisma/client");
exports.ORDER_TRANSITIONS = {
    [client_1.OrderStatus.PENDING]: [
        client_1.OrderStatus.IN_PREPRODUCTION,
        client_1.OrderStatus.IN_DESIGN,
        client_1.OrderStatus.CANCELLED,
    ],
    [client_1.OrderStatus.IN_PREPRODUCTION]: [
        client_1.OrderStatus.IN_DESIGN,
        client_1.OrderStatus.IN_PRODUCTION,
        client_1.OrderStatus.CANCELLED,
    ],
    [client_1.OrderStatus.IN_DESIGN]: [
        client_1.OrderStatus.IN_PRODUCTION,
        client_1.OrderStatus.CANCELLED,
    ],
    [client_1.OrderStatus.IN_PRODUCTION]: [
        client_1.OrderStatus.IN_PRINTING,
        client_1.OrderStatus.QUALITY_CHECK,
        client_1.OrderStatus.READY_FOR_DELIVERY,
        client_1.OrderStatus.CANCELLED,
    ],
    [client_1.OrderStatus.IN_PRINTING]: [
        client_1.OrderStatus.QUALITY_CHECK,
        client_1.OrderStatus.READY_FOR_DELIVERY,
        client_1.OrderStatus.CANCELLED,
    ],
    [client_1.OrderStatus.QUALITY_CHECK]: [
        client_1.OrderStatus.READY_FOR_DELIVERY,
        client_1.OrderStatus.CANCELLED,
    ],
    [client_1.OrderStatus.READY_FOR_DELIVERY]: [
        client_1.OrderStatus.DELIVERED,
        client_1.OrderStatus.CANCELLED,
    ],
    [client_1.OrderStatus.DELIVERED]: [client_1.OrderStatus.CANCELLED],
    [client_1.OrderStatus.CANCELLED]: [],
};
function canTransitionOrderStatus(currentStatus, nextStatus, paymentStatus) {
    if (currentStatus === nextStatus) {
        return true;
    }
    if (currentStatus === client_1.OrderStatus.CANCELLED) {
        return false;
    }
    if (currentStatus === client_1.OrderStatus.DELIVERED && nextStatus !== client_1.OrderStatus.CANCELLED) {
        return false;
    }
    if (nextStatus === client_1.OrderStatus.IN_PRODUCTION && paymentStatus !== client_1.PaymentStatus.PAID) {
        return false;
    }
    return exports.ORDER_TRANSITIONS[currentStatus]?.includes(nextStatus) ?? false;
}
async function applyOrderStatusTransition({ orderId, nextStatus, paymentStatus, tx, }) {
    const currentRows = await tx.$queryRaw `
    SELECT id, status, "paymentStatus" as "paymentStatus"
    FROM orders
    WHERE id = ${orderId}
    FOR UPDATE
  `;
    const current = currentRows[0];
    if (!current) {
        throw new Error('ORDER_NOT_FOUND');
    }
    const effectivePaymentStatus = paymentStatus ?? current.paymentStatus;
    if (!canTransitionOrderStatus(current.status, nextStatus, effectivePaymentStatus)) {
        throw new Error(`Invalid transition from ${current.status} to ${nextStatus}`);
    }
    const updated = await tx.order.update({
        where: { id: orderId },
        data: {
            status: nextStatus,
            paymentStatus: effectivePaymentStatus,
        },
    });
    return {
        id: updated.id,
        oldStatus: current.status,
        newStatus: nextStatus,
        oldPaymentStatus: current.paymentStatus,
        newPaymentStatus: effectivePaymentStatus,
    };
}
