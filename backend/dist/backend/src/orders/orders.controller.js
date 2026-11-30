"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OrdersController = void 0;
const common_1 = require("@nestjs/common");
const client_1 = require("@prisma/client");
const delegated_auth_1 = require("../shared/delegated-auth");
const orders_service_1 = require("./orders.service");
function isLocalLoopbackAddress(remoteAddress) {
    if (!remoteAddress) {
        return false;
    }
    const normalized = remoteAddress.trim();
    return (normalized === '127.0.0.1' ||
        normalized === '::1' ||
        normalized === '::ffff:127.0.0.1' ||
        normalized.startsWith('::ffff:127.0.0.1:') ||
        normalized.startsWith('127.0.0.1:'));
}
let OrdersController = class OrdersController {
    ordersService;
    constructor(ordersService) {
        this.ordersService = ordersService;
    }
    async transitionStatus(id, body, request) {
        if (process.env.NODE_ENV === 'production') {
            throw new common_1.ForbiddenException('This pilot endpoint is disabled in production.');
        }
        const forwardedFor = request.headers['x-forwarded-for'];
        const forwardedValue = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
        const remoteAddress = request.ip ?? request.socket?.remoteAddress ?? '';
        const isLocalRequest = isLocalLoopbackAddress(remoteAddress) ||
            (forwardedValue ? isLocalLoopbackAddress(forwardedValue) : false);
        if (!isLocalRequest) {
            throw new common_1.ForbiddenException('Orders lifecycle delegation is limited to local loopback requests.');
        }
        let delegatedIdentity;
        try {
            delegatedIdentity = (0, delegated_auth_1.verifyDelegatedIdentity)(request.headers, {
                allowedRoles: ['ADMIN', 'MANAGER'],
                scope: 'orders-lifecycle',
                maxAgeMs: 60_000,
            });
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Missing or invalid delegated identity.';
            if (/forbidden|role|local loopback|limited to local loopback/i.test(message)) {
                throw new common_1.ForbiddenException(message);
            }
            throw new common_1.UnauthorizedException(message);
        }
        const accessCheck = await this.ordersService.validateDelegatedUser(delegatedIdentity.userId, delegatedIdentity.email);
        if (!accessCheck.ok) {
            throw new common_1.ForbiddenException(accessCheck.error);
        }
        const statusValue = String(body?.status ?? '').trim();
        if (!statusValue || !(statusValue in client_1.OrderStatus)) {
            throw new common_1.HttpException({ error: 'Invalid order status' }, common_1.HttpStatus.BAD_REQUEST);
        }
        const result = await this.ordersService.transitionStatus({
            orderId: id,
            status: statusValue,
        });
        if (!result.ok) {
            throw new common_1.HttpException({ error: result.error }, result.status);
        }
        return result.order;
    }
};
exports.OrdersController = OrdersController;
__decorate([
    (0, common_1.Patch)('orders/:id/status'),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], OrdersController.prototype, "transitionStatus", null);
exports.OrdersController = OrdersController = __decorate([
    (0, common_1.Controller)('dev'),
    __metadata("design:paramtypes", [orders_service_1.OrdersService])
], OrdersController);
