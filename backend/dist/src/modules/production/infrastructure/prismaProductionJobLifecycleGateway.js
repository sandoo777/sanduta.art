"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createProductionJobLifecycleGateway = createProductionJobLifecycleGateway;
const prisma_1 = require("@/lib/prisma");
function createProductionJobLifecycleGateway(tx = prisma_1.prisma, jobOverride) {
    return {
        async findJobForTransition(jobId) {
            if (jobOverride && jobOverride.id === jobId) {
                return jobOverride;
            }
            const job = await tx.productionJob.findUnique({
                where: { id: jobId },
                select: {
                    id: true,
                    status: true,
                    machineId: true,
                    printMethodId: true,
                    materialId: true,
                    assignedToId: true,
                    quantity: true,
                    startedAt: true,
                    completedAt: true,
                },
            });
            if (!job) {
                return null;
            }
            return {
                id: job.id,
                status: job.status,
                machineId: job.machineId,
                printMethodId: job.printMethodId,
                materialId: job.materialId,
                assignedToId: job.assignedToId,
                quantity: job.quantity ? Number(job.quantity) : null,
                startedAt: job.startedAt,
                completedAt: job.completedAt,
            };
        },
        async findUserById(userId) {
            if (!tx.user?.findUnique) {
                return null;
            }
            return tx.user.findUnique({
                where: { id: userId },
                select: { id: true, role: true },
            });
        },
        async findMachineById(machineId) {
            if (!tx.machine?.findUnique) {
                return null;
            }
            return tx.machine.findUnique({
                where: { id: machineId },
                select: {
                    id: true,
                    name: true,
                    active: true,
                    status: true,
                    compatiblePrintMethodIds: true,
                },
            });
        },
        async findPrintMethodById(printMethodId) {
            if (!tx.printMethod?.findUnique) {
                return null;
            }
            const printMethod = await tx.printMethod.findUnique({
                where: { id: printMethodId },
                select: {
                    id: true,
                    name: true,
                    active: true,
                    isOutsourced: true,
                    costFurnizorPerM2: true,
                    costFurnizorPerUnit: true,
                    markup: true,
                },
            });
            if (!printMethod) {
                return null;
            }
            return {
                id: printMethod.id,
                name: printMethod.name,
                active: printMethod.active,
                isOutsourced: printMethod.isOutsourced,
                costFurnizorPerM2: printMethod.costFurnizorPerM2 ? Number(printMethod.costFurnizorPerM2) : null,
                costFurnizorPerUnit: printMethod.costFurnizorPerUnit ? Number(printMethod.costFurnizorPerUnit) : null,
                markup: printMethod.markup ? Number(printMethod.markup) : null,
            };
        },
        async getCompatibleMaterials({ printMethodId }) {
            if (!tx.material?.findMany) {
                return [];
            }
            const where = { active: true };
            if (printMethodId) {
                where.compatibleMethods = { some: { id: printMethodId } };
            }
            const materials = await tx.material.findMany({
                where,
                select: { id: true },
            });
            return materials;
        },
        async updateProductionJobStatus(jobId, data) {
            if (jobOverride) {
                return {
                    ...jobOverride,
                    ...data,
                    id: jobId,
                };
            }
            if (!tx.productionJob?.update) {
                return null;
            }
            const updated = await tx.productionJob.update({
                where: { id: jobId },
                data,
                select: {
                    id: true,
                    status: true,
                    machineId: true,
                    printMethodId: true,
                    materialId: true,
                    assignedToId: true,
                    quantity: true,
                    startedAt: true,
                    completedAt: true,
                },
            });
            return {
                id: updated.id,
                status: updated.status,
                machineId: updated.machineId,
                printMethodId: updated.printMethodId,
                materialId: updated.materialId,
                assignedToId: updated.assignedToId,
                quantity: updated.quantity ? Number(updated.quantity) : null,
                startedAt: updated.startedAt,
                completedAt: updated.completedAt,
            };
        },
        async releaseMachine(machineId) {
            if (!tx.machine?.update) {
                return;
            }
            await tx.machine.update({
                where: { id: machineId },
                data: { status: 'AVAILABLE' },
            });
        },
        async reserveMachine(machineId) {
            if (!tx.machine?.update) {
                return;
            }
            await tx.machine.update({
                where: { id: machineId },
                data: { status: 'BUSY' },
            });
        },
    };
}
