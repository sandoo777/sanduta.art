"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PRODUCTION_STATUS_LABELS = exports.PAYMENT_STATUS_LABELS = exports.ORDER_STATUS_LABELS = exports.SaleUnit = exports.ProductType = exports.ActivityType = exports.NotificationType = exports.CustomerSource = exports.ProductionPriority = exports.ProductionStatus = exports.PaymentStatus = exports.OrderChannel = exports.OrderSource = exports.OrderStatus = exports.UserRole = void 0;
exports.isOrderWithRelations = isOrderWithRelations;
exports.isProductWithRelations = isProductWithRelations;
exports.hasOrderItems = hasOrderItems;
const client_1 = require("@prisma/client");
Object.defineProperty(exports, "UserRole", { enumerable: true, get: function () { return client_1.UserRole; } });
Object.defineProperty(exports, "OrderStatus", { enumerable: true, get: function () { return client_1.OrderStatus; } });
Object.defineProperty(exports, "OrderSource", { enumerable: true, get: function () { return client_1.OrderSource; } });
Object.defineProperty(exports, "OrderChannel", { enumerable: true, get: function () { return client_1.OrderChannel; } });
Object.defineProperty(exports, "PaymentStatus", { enumerable: true, get: function () { return client_1.PaymentStatus; } });
Object.defineProperty(exports, "ProductionStatus", { enumerable: true, get: function () { return client_1.ProductionStatus; } });
Object.defineProperty(exports, "ProductionPriority", { enumerable: true, get: function () { return client_1.ProductionPriority; } });
Object.defineProperty(exports, "CustomerSource", { enumerable: true, get: function () { return client_1.CustomerSource; } });
Object.defineProperty(exports, "NotificationType", { enumerable: true, get: function () { return client_1.NotificationType; } });
Object.defineProperty(exports, "ActivityType", { enumerable: true, get: function () { return client_1.ActivityType; } });
Object.defineProperty(exports, "ProductType", { enumerable: true, get: function () { return client_1.ProductType; } });
Object.defineProperty(exports, "SaleUnit", { enumerable: true, get: function () { return client_1.SaleUnit; } });
exports.ORDER_STATUS_LABELS = {
    PENDING: 'În așteptare',
    IN_PREPRODUCTION: 'În pre-producție',
    IN_DESIGN: 'În design',
    IN_PRODUCTION: 'În producție',
    IN_PRINTING: 'În print',
    QUALITY_CHECK: 'Control calitate',
    READY_FOR_DELIVERY: 'Gata pentru livrare',
    DELIVERED: 'Livrată',
    CANCELLED: 'Anulată',
};
exports.PAYMENT_STATUS_LABELS = {
    PENDING: 'Neplatită',
    PAID: 'Platită',
    FAILED: 'Eșuată',
    REFUNDED: 'Rambursată',
};
exports.PRODUCTION_STATUS_LABELS = {
    PENDING: 'Planificată',
    IN_PROGRESS: 'În lucru',
    ON_HOLD: 'În așteptare',
    COMPLETED: 'Finalizată',
    CANCELED: 'Anulată',
};
function isOrderWithRelations(order) {
    return 'orderItems' in order || 'customer' in order;
}
function isProductWithRelations(product) {
    return 'category' in product || 'variants' in product;
}
function hasOrderItems(order) {
    return 'orderItems' in order && Array.isArray(order.orderItems);
}
