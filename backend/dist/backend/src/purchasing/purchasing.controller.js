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
exports.PurchasingController = void 0;
const common_1 = require("@nestjs/common");
const client_1 = require("@prisma/client");
const adapter_pg_1 = require("@prisma/adapter-pg");
const pg_1 = require("pg");
const delegated_auth_1 = require("../shared/delegated-auth");
const purchasing_service_1 = require("./purchasing.service");
const receiptCommandIdentity_1 = require("../../../src/modules/purchasing/application/receiptCommandIdentity");
const backendPool = new pg_1.Pool({
    connectionString: process.env.TEST_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:password@127.0.0.1:5432/sanduta',
});
const prisma = new client_1.PrismaClient({ adapter: new adapter_pg_1.PrismaPg(backendPool) });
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
let PurchasingController = class PurchasingController {
    purchasingService;
    constructor(purchasingService) {
        this.purchasingService = purchasingService;
    }
    async receivePurchaseOrder(id, body, request) {
        if (process.env.NODE_ENV === 'production') {
            throw new common_1.ForbiddenException('This pilot endpoint is disabled in production.');
        }
        const forwardedFor = request.headers['x-forwarded-for'];
        const forwardedValue = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
        const remoteAddress = request.ip ?? request.socket?.remoteAddress ?? '';
        const isLocalRequest = isLocalLoopbackAddress(remoteAddress) ||
            (forwardedValue ? isLocalLoopbackAddress(forwardedValue) : false);
        if (!isLocalRequest) {
            throw new common_1.ForbiddenException('Purchase receiving delegation is limited to local loopback requests.');
        }
        const normalizedLines = (0, receiptCommandIdentity_1.normalizeReceiptLines)((Array.isArray(body.receivedQuantities) ? body.receivedQuantities : []).map((item) => ({
            materialId: item?.materialId,
            quantity: item?.quantity,
            unit: item?.unit,
        })));
        const payloadHash = (0, receiptCommandIdentity_1.computeReceiptPayloadHash)(normalizedLines);
        let delegatedIdentity;
        try {
            delegatedIdentity = (0, delegated_auth_1.verifyDelegatedIdentity)(request.headers, {
                allowedRoles: ['ADMIN', 'MANAGER', 'OPERATOR'],
                scope: 'purchase-receiving',
                maxAgeMs: 60_000,
                expectedCommand: {
                    resourceId: id,
                    method: 'POST',
                    payloadHash,
                },
            });
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Missing or invalid delegated identity.';
            if (/forbidden|role|local loopback|limited to local loopback/i.test(message)) {
                throw new common_1.ForbiddenException(message);
            }
            throw new common_1.UnauthorizedException(message);
        }
        const dbUser = await prisma.user.findUnique({
            where: { id: delegatedIdentity.userId },
            select: { id: true, email: true, role: true, active: true },
        });
        if (!dbUser || !dbUser.active || !['ADMIN', 'MANAGER', 'OPERATOR'].includes(dbUser.role)) {
            throw new common_1.ForbiddenException('Delegated identity role is no longer authorized for this operation.');
        }
        if (dbUser.email && delegatedIdentity.email && dbUser.email.toLowerCase() !== delegatedIdentity.email.toLowerCase()) {
            throw new common_1.ForbiddenException('Delegated identity email does not match the current account.');
        }
        const receivedQuantities = (Array.isArray(body.receivedQuantities) ? body.receivedQuantities : []).map((item) => ({
            materialId: String(item?.materialId ?? '').trim(),
            quantity: item?.quantity ?? 0,
            unit: item?.unit ?? 'unit',
        }));
        const result = await this.purchasingService.receivePurchaseOrder({
            purchaseOrderId: id,
            actorUserId: delegatedIdentity.userId,
            receivedQuantities,
            commandIdentity: delegatedIdentity.command
                ? {
                    commandId: delegatedIdentity.command.commandId,
                    scope: 'purchase-receiving',
                    audience: 'sanduta-art-backend',
                    method: delegatedIdentity.command.method,
                    resourceId: delegatedIdentity.command.resourceId,
                    payloadHash: delegatedIdentity.command.payloadHash,
                }
                : undefined,
        });
        if (!result.ok) {
            throw new common_1.HttpException({ error: result.error }, result.status);
        }
        return {
            ok: true,
            item: {
                id: result.purchaseOrder.id,
                status: result.purchaseOrder.status,
            },
            replayed: result.replayed ?? false,
        };
    }
};
exports.PurchasingController = PurchasingController;
__decorate([
    (0, common_1.Post)('purchase-orders/:id/receive'),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], PurchasingController.prototype, "receivePurchaseOrder", null);
exports.PurchasingController = PurchasingController = __decorate([
    (0, common_1.Controller)('dev'),
    __metadata("design:paramtypes", [purchasing_service_1.PurchasingService])
], PurchasingController);
