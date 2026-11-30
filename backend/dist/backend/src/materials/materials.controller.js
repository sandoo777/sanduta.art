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
exports.MaterialsController = void 0;
const common_1 = require("@nestjs/common");
const delegated_auth_1 = require("../shared/delegated-auth");
const materials_service_1 = require("./materials.service");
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
let MaterialsController = class MaterialsController {
    materialsService;
    constructor(materialsService) {
        this.materialsService = materialsService;
    }
    async consumeMaterial(id, body, request) {
        if (process.env.NODE_ENV === 'production') {
            throw new common_1.ForbiddenException('This pilot endpoint is disabled in production.');
        }
        const forwardedFor = request.headers['x-forwarded-for'];
        const forwardedValue = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
        const remoteAddress = request.ip ?? request.socket?.remoteAddress ?? '';
        const isLocalRequest = isLocalLoopbackAddress(remoteAddress) ||
            (forwardedValue ? isLocalLoopbackAddress(forwardedValue) : false);
        if (!isLocalRequest) {
            throw new common_1.ForbiddenException('Material consumption delegation is limited to local loopback requests.');
        }
        let delegatedIdentity;
        try {
            delegatedIdentity = (0, delegated_auth_1.verifyDelegatedIdentity)(request.headers, {
                allowedRoles: ['ADMIN', 'MANAGER', 'OPERATOR'],
                scope: 'materials-consumption',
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
        const accessCheck = await this.materialsService.validateDelegatedUser(delegatedIdentity.userId, delegatedIdentity.email);
        if (!accessCheck.ok) {
            throw new common_1.ForbiddenException(accessCheck.error);
        }
        const result = await this.materialsService.consumeMaterial({
            jobId: id,
            materialId: String(body.materialId ?? '').trim(),
            formatId: body.formatId ?? null,
            width_mm: body.width_mm ?? null,
            height_mm: body.height_mm ?? null,
            length_mm: body.length_mm ?? null,
            quantity: body.quantity ?? null,
            unit: body.unit ?? null,
            actorUserId: delegatedIdentity.userId,
        });
        if (!result.ok) {
            if (result.status === 409) {
                throw new common_1.HttpException(result.payload, common_1.HttpStatus.CONFLICT);
            }
            const message = result.payload.errors[0]?.message ?? 'Material consumption failed';
            throw new common_1.HttpException({ error: message }, result.status);
        }
        return result;
    }
};
exports.MaterialsController = MaterialsController;
__decorate([
    (0, common_1.Post)('production-jobs/:id/consume-material'),
    (0, common_1.HttpCode)(common_1.HttpStatus.CREATED),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], MaterialsController.prototype, "consumeMaterial", null);
exports.MaterialsController = MaterialsController = __decorate([
    (0, common_1.Controller)('dev'),
    __metadata("design:paramtypes", [materials_service_1.MaterialsService])
], MaterialsController);
