"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.transitionProductionJobStatus = transitionProductionJobStatus;
const job_rules_1 = require("@/lib/production/job-rules");
function normalizeMachineStatus(value) {
    return value;
}
async function transitionProductionJobStatus(input, gateway) {
    const jobId = input.jobId?.trim();
    if (!jobId) {
        return { ok: false, status: 400, error: 'Production job ID is required' };
    }
    const job = await gateway.findJobForTransition(jobId);
    if (!job) {
        return { ok: false, status: 404, error: 'Production job not found' };
    }
    if (!(0, job_rules_1.canTransitionProductionStatus)(job.status, input.nextStatus)) {
        return {
            ok: false,
            status: 400,
            error: `Invalid status transition: ${job.status} → ${input.nextStatus}`,
        };
    }
    if (input.assignedToId !== undefined && input.assignedToId !== job.assignedToId) {
        const assignedUser = await gateway.findUserById(input.assignedToId || '');
        if (!assignedUser) {
            return { ok: false, status: 404, error: 'Assigned user not found' };
        }
        if (!['MANAGER', 'OPERATOR'].includes(assignedUser.role)) {
            return {
                ok: false,
                status: 400,
                error: 'Assigned user must be MANAGER or OPERATOR',
            };
        }
    }
    const effectiveMachineId = input.machineId !== undefined ? input.machineId || null : job.machineId || null;
    const effectivePrintMethodId = input.printMethodId !== undefined ? input.printMethodId || null : job.printMethodId || null;
    const effectiveMaterialId = input.materialId !== undefined ? input.materialId || null : job.materialId || null;
    const isTerminalTarget = input.nextStatus === 'COMPLETED' || input.nextStatus === 'CANCELED';
    if (input.machineId !== undefined && input.machineId && input.machineId !== job.machineId) {
        const machine = await gateway.findMachineById(input.machineId);
        if (!machine) {
            return { ok: false, status: 404, error: 'Machine not found' };
        }
        if (!machine.active) {
            return { ok: false, status: 409, error: `Echipamentul "${machine.name}" este inactiv` };
        }
        if (normalizeMachineStatus(machine.status) === 'BUSY') {
            return { ok: false, status: 409, error: `Echipamentul "${machine.name}" este deja ocupat de alt job` };
        }
        if (normalizeMachineStatus(machine.status) === 'MAINTENANCE') {
            return { ok: false, status: 409, error: `Echipamentul "${machine.name}" este în mentenanță` };
        }
        if (effectivePrintMethodId && machine.compatiblePrintMethodIds && !machine.compatiblePrintMethodIds.includes(effectivePrintMethodId)) {
            return {
                ok: false,
                status: 400,
                error: `Echipamentul "${machine.name}" nu suportă metoda de tipărire selectată`,
            };
        }
    }
    if (effectiveMachineId && !isTerminalTarget && effectivePrintMethodId && !effectiveMaterialId) {
        const currentMachine = await gateway.findMachineById(effectiveMachineId);
        if (currentMachine && currentMachine.compatiblePrintMethodIds && !currentMachine.compatiblePrintMethodIds.includes(effectivePrintMethodId)) {
            return {
                ok: false,
                status: 400,
                error: `Echipamentul "${currentMachine.name}" nu suportă metoda de tipărire selectată`,
            };
        }
    }
    if (effectivePrintMethodId && effectiveMachineId && !isTerminalTarget) {
        const printMethod = await gateway.findPrintMethodById(effectivePrintMethodId);
        if (!printMethod) {
            return { ok: false, status: 404, error: 'Print method not found' };
        }
        if (!printMethod.active) {
            return { ok: false, status: 409, error: `Metoda de tipărire "${printMethod.name}" este inactivă` };
        }
    }
    if (effectivePrintMethodId && effectiveMaterialId && !isTerminalTarget) {
        const compatibleMaterials = await gateway.getCompatibleMaterials({
            printMethodId: effectivePrintMethodId,
            equipmentId: effectiveMachineId || undefined,
        });
        const matchesMaterial = compatibleMaterials.some((material) => material.id === effectiveMaterialId);
        if (!matchesMaterial) {
            return {
                ok: false,
                status: 400,
                error: 'Materialul selectat nu este compatibil cu metoda și echipamentul alese',
            };
        }
    }
    const updateData = {
        status: input.nextStatus,
    };
    if (input.nextStatus === 'IN_PROGRESS' && !job.startedAt) {
        updateData.startedAt = new Date();
    }
    if (input.nextStatus === 'COMPLETED' && !job.completedAt) {
        updateData.completedAt = new Date();
    }
    if (input.nextStatus !== 'COMPLETED' && job.status === 'COMPLETED') {
        updateData.completedAt = null;
    }
    if (input.machineId !== undefined) {
        updateData.machineId = input.machineId || null;
    }
    if (input.printMethodId !== undefined) {
        updateData.printMethodId = input.printMethodId || null;
    }
    if (input.materialId !== undefined) {
        updateData.materialId = input.materialId || null;
    }
    if (input.assignedToId !== undefined) {
        updateData.assignedToId = input.assignedToId || null;
    }
    if (job.machineId && (isTerminalTarget || (input.machineId !== undefined && input.machineId !== job.machineId))) {
        await gateway.releaseMachine(job.machineId);
    }
    if (input.machineId && input.machineId !== job.machineId && !isTerminalTarget) {
        await gateway.reserveMachine(input.machineId);
    }
    const updatedJob = await gateway.updateProductionJobStatus(jobId, updateData);
    if (!updatedJob) {
        return { ok: false, status: 404, error: 'Production job not found' };
    }
    return {
        ok: true,
        job: updatedJob,
    };
}
