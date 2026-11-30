"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateOrderStatusTransition = validateOrderStatusTransition;
exports.transitionOrderStatus = transitionOrderStatus;
const client_1 = require("@prisma/client");
const order_status_transitions_1 = require("@/lib/order-status-transitions");
function validateOrderStatusTransition(currentStatus, nextStatus, paymentStatus) {
    if (!(0, order_status_transitions_1.canTransitionOrderStatus)(currentStatus, nextStatus, paymentStatus)) {
        throw new Error(`Invalid transition from ${currentStatus} to ${nextStatus}`);
    }
}
async function transitionOrderStatus({ orderId, currentStatus, nextStatus, paymentStatus, tx, }) {
    const effectivePaymentStatus = paymentStatus ?? client_1.PaymentStatus.PENDING;
    validateOrderStatusTransition(currentStatus, nextStatus, effectivePaymentStatus);
    return (0, order_status_transitions_1.applyOrderStatusTransition)({
        orderId,
        nextStatus,
        paymentStatus: effectivePaymentStatus,
        tx,
    });
}
