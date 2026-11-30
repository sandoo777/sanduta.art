"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MaterialsService = void 0;
const common_1 = require("@nestjs/common");
const client_1 = require("@prisma/client");
const adapter_pg_1 = require("@prisma/adapter-pg");
const pg_1 = require("pg");
const consumeMaterialForProductionJob_1 = require("../../../src/modules/materials/application/consumeMaterialForProductionJob");
const prismaProductionJobConsumptionGateway_1 = require("../../../src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway");
const backendPool = new pg_1.Pool({
    connectionString: process.env.TEST_DATABASE_URL ??
        process.env.DATABASE_URL ??
        'postgresql://postgres:password@127.0.0.1:5432/sanduta',
});
const prisma = new client_1.PrismaClient({ adapter: new adapter_pg_1.PrismaPg(backendPool) });
let MaterialsService = class MaterialsService {
    async validateDelegatedUser(userId, email) {
        const dbUser = await prisma.user.findUnique({
            where: { id: userId },
            select: { id: true, email: true, role: true, active: true },
        });
        if (!dbUser || !dbUser.active || !['ADMIN', 'MANAGER', 'OPERATOR'].includes(dbUser.role)) {
            return { ok: false, status: 403, error: 'Delegated identity role is no longer authorized for this operation.' };
        }
        if (dbUser.email && email && dbUser.email.toLowerCase() !== email.toLowerCase()) {
            return { ok: false, status: 403, error: 'Delegated identity email does not match the current account.' };
        }
        return { ok: true, user: dbUser };
    }
    async consumeMaterial(input) {
        return prisma.$transaction(async (tx) => {
            const gateway = (0, prismaProductionJobConsumptionGateway_1.createProductionJobConsumptionGateway)(tx);
            return (0, consumeMaterialForProductionJob_1.consumeMaterialForProductionJob)(input, gateway);
        });
    }
};
exports.MaterialsService = MaterialsService;
exports.MaterialsService = MaterialsService = __decorate([
    (0, common_1.Injectable)()
], MaterialsService);
