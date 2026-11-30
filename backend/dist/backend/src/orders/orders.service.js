"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OrdersService = void 0;
const common_1 = require("@nestjs/common");
const client_1 = require("@prisma/client");
const adapter_pg_1 = require("@prisma/adapter-pg");
const pg_1 = require("pg");
const transitionOrderStatus_1 = require("../../../src/modules/orders/application/transitionOrderStatus");
const backendPool = new pg_1.Pool({
    connectionString: process.env.TEST_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:password@127.0.0.1:5432/sanduta',
});
const prisma = new client_1.PrismaClient({ adapter: new adapter_pg_1.PrismaPg(backendPool) });
let OrdersService = class OrdersService {
    async validateDelegatedUser(userId, email) {
        const dbUser = await prisma.user.findUnique({
            where: { id: userId },
            select: { id: true, email: true, role: true, active: true },
        });
        if (!dbUser || !dbUser.active || !['ADMIN', 'MANAGER'].includes(dbUser.role)) {
            return { ok: false, status: 403, error: 'Delegated identity role is no longer authorized for this operation.' };
        }
        if (dbUser.email && email && dbUser.email.toLowerCase() !== email.toLowerCase()) {
            return { ok: false, status: 403, error: 'Delegated identity email does not match the current account.' };
        }
        return { ok: true, user: dbUser };
    }
    async transitionStatus(input) {
        try {
            const result = await prisma.$transaction(async (tx) => {
                const existing = await tx.order.findUnique({
                    where: { id: input.orderId },
                    select: { id: true, status: true, paymentStatus: true },
                });
                if (!existing) {
                    return { ok: false, status: 404, error: 'Order not found' };
                }
                await (0, transitionOrderStatus_1.transitionOrderStatus)({
                    orderId: input.orderId,
                    currentStatus: existing.status,
                    nextStatus: input.status,
                    paymentStatus: existing.paymentStatus,
                    tx,
                });
                const updated = await tx.order.update({
                    where: { id: input.orderId },
                    data: {},
                    select: {
                        id: true,
                        status: true,
                        updatedAt: true,
                    },
                });
                return { ok: true, order: updated };
            });
            return result;
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to update order status';
            if (message.includes('Invalid transition from')) {
                return { ok: false, status: 400, error: message };
            }
            if (message === 'ORDER_NOT_FOUND') {
                return { ok: false, status: 404, error: 'Order not found' };
            }
            return { ok: false, status: 500, error: 'Failed to update order status' };
        }
    }
};
exports.OrdersService = OrdersService;
exports.OrdersService = OrdersService = __decorate([
    (0, common_1.Injectable)()
], OrdersService);
