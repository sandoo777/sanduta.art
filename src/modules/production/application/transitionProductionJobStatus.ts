import { MachineStatus, type ProductionStatus, type UserRole } from '@prisma/client';

import { canTransitionProductionStatus } from '@/lib/production/job-rules';

export type ProductionJobStatusTransitionRecord = {
  id: string;
  status: ProductionStatus;
  machineId?: string | null;
  printMethodId?: string | null;
  materialId?: string | null;
  assignedToId?: string | null;
  quantity?: number | null;
  startedAt?: Date | null;
  completedAt?: Date | null;
};

export type ProductionJobLifecycleGateway = {
  findJobForTransition(jobId: string): Promise<ProductionJobStatusTransitionRecord | null>;
  findUserById(userId: string): Promise<{ id: string; role: UserRole } | null>;
  findMachineById(machineId: string): Promise<{
    id: string;
    name: string;
    active: boolean;
    status: MachineStatus | 'AVAILABLE' | 'BUSY' | 'MAINTENANCE';
    compatiblePrintMethodIds?: string[];
  } | null>;
  findPrintMethodById(printMethodId: string): Promise<{
    id: string;
    name: string;
    active: boolean;
    isOutsourced: boolean;
    costFurnizorPerM2?: number | string | null;
    costFurnizorPerUnit?: number | string | null;
    markup?: number | string | null;
  } | null>;
  getCompatibleMaterials(input: {
    printMethodId?: string | null;
    equipmentId?: string | null;
  }): Promise<Array<{ id: string }>>;
  updateProductionJobStatus(
    jobId: string,
    data: Partial<Pick<ProductionJobStatusTransitionRecord, 'status' | 'startedAt' | 'completedAt' | 'machineId' | 'printMethodId' | 'materialId' | 'assignedToId'>>
  ): Promise<ProductionJobStatusTransitionRecord | null>;
  releaseMachine(machineId: string): Promise<void>;
  reserveMachine(machineId: string): Promise<void>;
};

export type TransitionProductionJobStatusInput = {
  jobId: string;
  nextStatus: ProductionStatus;
  actorUserId: string;
  machineId?: string | null;
  printMethodId?: string | null;
  materialId?: string | null;
  assignedToId?: string | null;
};

export type TransitionProductionJobStatusSuccess = {
  ok: true;
  job: ProductionJobStatusTransitionRecord;
};

export type TransitionProductionJobStatusFailure = {
  ok: false;
  status: number;
  error: string;
};

export type TransitionProductionJobStatusResult =
  | TransitionProductionJobStatusSuccess
  | TransitionProductionJobStatusFailure;

function normalizeMachineStatus(value: string): MachineStatus | 'AVAILABLE' | 'BUSY' | 'MAINTENANCE' {
  return value as MachineStatus | 'AVAILABLE' | 'BUSY' | 'MAINTENANCE';
}

export async function transitionProductionJobStatus(
  input: TransitionProductionJobStatusInput,
  gateway: ProductionJobLifecycleGateway,
): Promise<TransitionProductionJobStatusResult> {
  const jobId = input.jobId?.trim();
  if (!jobId) {
    return { ok: false, status: 400, error: 'Production job ID is required' };
  }

  const job = await gateway.findJobForTransition(jobId);
  if (!job) {
    return { ok: false, status: 404, error: 'Production job not found' };
  }

  if (!canTransitionProductionStatus(job.status, input.nextStatus)) {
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

  const updateData: Partial<Pick<ProductionJobStatusTransitionRecord, 'status' | 'startedAt' | 'completedAt' | 'machineId' | 'printMethodId' | 'materialId' | 'assignedToId'>> = {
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
