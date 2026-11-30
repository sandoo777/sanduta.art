import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { validateMachinePayload } from '@/modules/machines/validation';
import { normalizeEquipmentType, normalizeMaintenanceType } from '@/modules/machines/types';
import type { EquipmentType, MachineStatus, Prisma } from '@prisma/client';

// ─── helpers ────────────────────────────────────────────────────────────────

function serializeMachine(
  machine: Record<string, unknown>
) {
  const n = (v: unknown) => (v != null ? Number(v) : null);
  const {
    compatiblePrintMethodIds: _compatiblePrintMethodIds,
    compatiblePrintMethods: _compatiblePrintMethods,
    ...machineWithoutPrintMethodCompatibility
  } = machine;

  return {
    ...machineWithoutPrintMethodCompatibility,
    costPerHour:         n(machine.costPerHour),
    speedM2PerHour:      n(machine.speedM2PerHour),
    inkPerM2:            n(machine.inkPerM2),
    materialPerM2:       n(machine.materialPerM2),
    headAmortPerM2:      n(machine.headAmortPerM2),
    printerAmortPerM2:   n(machine.printerAmortPerM2),
    maintCostPerM2:      n(machine.maintCostPerM2),
    operatorCostPerHour: n(machine.operatorCostPerHour),
    energyConsumptionKw: n(machine.energyConsumptionKw),
    printMarginsMm:      n(machine.printMarginsMm),
    purchaseCostMdl:     n(machine.purchaseCostMdl),
    expectedLifetimePages: machine.expectedLifetimePages != null ? Number(machine.expectedLifetimePages) : null,
    electricityCostPerKwh: n(machine.electricityCostPerKwh),
    costClickColor:      n(machine.costClickColor),
    costClickBW:         n(machine.costClickBW),
    servicePerClick:     n(machine.servicePerClick),
  };
}

async function loadMaterials(ids: string[] | null | undefined) {
  const safeIds = Array.isArray(ids) ? ids : [];
  if (safeIds.length === 0) return [];
  return prisma.material.findMany({
    where: { id: { in: safeIds } },
    select: { id: true, name: true, unit: true },
  });
}

async function loadPrintMethods(ids: string[] | null | undefined) {
  const safeIds = Array.isArray(ids) ? ids : [];
  if (safeIds.length === 0) return [];
  return prisma.printMethod.findMany({
    where: { id: { in: safeIds } },
    select: { id: true, name: true, type: true },
  });
}

async function validateMaterialIds(ids: string[]): Promise<string | null> {
  if (ids.length === 0) return null;
  const found = await prisma.material.count({ where: { id: { in: ids } } });
  if (found !== ids.length) {
    return 'Unul sau mai multe materiale selectate nu există';
  }
  return null;
}

async function validatePrintMethodIds(ids: string[]): Promise<string | null> {
  if (ids.length === 0) return null;
  const found = await prisma.printMethod.count({ where: { id: { in: ids } } });
  if (found !== ids.length) {
    return 'Unul sau mai multe metode de print selectate nu există';
  }
  return null;
}

function validateByType(body: Record<string, unknown>): string | null {
  return validateMachinePayload(body);
}

// ─── GET /api/admin/machines/[id] ───────────────────────────────────────────

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || !['ADMIN', 'MANAGER'].includes(session.user.role)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const machine = await prisma.machine.findUnique({
      where: { id },
    });

    if (!machine) {
      return NextResponse.json({ error: 'Machine not found' }, { status: 404 });
    }

    const maintenanceHistory = await prisma.machineMaintenanceRecord.findMany({
      where: { machineId: id },
      orderBy: { date: 'desc' },
    });

    const materials = await loadMaterials(machine.compatibleMaterialIds);
    const printMethods = await loadPrintMethods(machine.compatiblePrintMethodIds);
    return NextResponse.json({
      ...serializeMachine({
        ...machine,
        maintenanceHistory,
      } as unknown as Record<string, unknown>),
      maintenanceHistory: maintenanceHistory.map((record) => ({
        ...record,
        cost: record.cost != null ? Number(record.cost) : null,
        date: record.date ? new Date(record.date).toISOString() : null,
      })),
      compatibleMaterials: materials,
      compatiblePrintMethods: printMethods,
    });
  } catch (error) {
    console.error('Error fetching machine:', error);
    return NextResponse.json({ error: 'Failed to fetch machine' }, { status: 500 });
  }
}

// ─── PATCH /api/admin/machines/[id] ─────────────────────────────────────────

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || !['ADMIN', 'MANAGER'].includes(session.user.role)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json() as Record<string, unknown>;

    // Validate type-specific fields only if equipmentType is provided
    if (body.equipmentType !== undefined) {
      const validationError = validateByType(body);
      if (validationError) {
        return NextResponse.json({ error: validationError }, { status: 422 });
      }
    }

    // Validate that material IDs exist in DB
    if (Array.isArray(body.compatibleMaterialIds)) {
      const matError = await validateMaterialIds(body.compatibleMaterialIds as string[]);
      if (matError) {
        return NextResponse.json({ error: matError }, { status: 422 });
      }
    }

    if (Array.isArray(body.compatiblePrintMethodIds)) {
      const printError = await validatePrintMethodIds(body.compatiblePrintMethodIds as string[]);
      if (printError) {
        return NextResponse.json({ error: printError }, { status: 422 });
      }
    }

    const n = (v: unknown) => (v != null ? Number(v) : null);
    const updateData: Record<string, unknown> = {};
    const rawMaintenanceHistory = Array.isArray(body.maintenanceHistory) ? body.maintenanceHistory as Record<string, unknown>[] : [];

    // Scalar fields – only set if key present in body
    const scalarFields = ['name', 'type', 'equipmentType', 'productionMode', 'status', 'speed', 'maxFormat', 'description', 'notes'] as const;
    for (const f of scalarFields) {
      if (f in body) {
        if (f === 'equipmentType') {
          updateData[f] = normalizeEquipmentType(String(body[f])) as EquipmentType;
        } else if (f === 'status') {
          updateData[f] = (body[f] === 'AVAILABLE' || body[f] === 'BUSY' || body[f] === 'MAINTENANCE')
            ? body[f] as MachineStatus
            : 'AVAILABLE';
        } else {
          updateData[f] = body[f] ?? null;
        }
      }
    }

    // Boolean
    if ('active' in body) updateData.active = Boolean(body.active);

    if ('equipmentTypeCatalogItemId' in body) {
      const rawCatalogItemId = body.equipmentTypeCatalogItemId;
      updateData.equipmentTypeCatalogItemId = typeof rawCatalogItemId === 'string' && rawCatalogItemId.trim().length > 0
        ? rawCatalogItemId
        : null;
    }

    // Integer fields
    if ('maxWidth'      in body) updateData.maxWidth      = body.maxWidth      != null ? Math.round(n(body.maxWidth)!)      : null;
    if ('maxHeight'     in body) updateData.maxHeight     = body.maxHeight     != null ? Math.round(n(body.maxHeight)!)     : null;
    if ('maxGramWeight' in body) updateData.maxGramWeight = body.maxGramWeight != null ? Math.round(n(body.maxGramWeight)!) : null;
    if ('speedPpm'      in body) updateData.speedPpm      = body.speedPpm      != null ? Math.round(n(body.speedPpm)!)      : null;

    // Decimal fields
    const decimalFields = [
      'costPerHour', 'operatorCostPerHour', 'energyConsumptionKw',
      'speedM2PerHour', 'inkPerM2', 'materialPerM2', 'headAmortPerM2',
      'printerAmortPerM2', 'maintCostPerM2',
      'costClickColor', 'costClickBW', 'servicePerClick',
    ] as const;
    for (const f of decimalFields) {
      if (f in body) updateData[f] = n(body[f]);
    }

    // Array fields
    if ('compatibleMaterialIds'    in body) updateData.compatibleMaterialIds    = Array.isArray(body.compatibleMaterialIds)    ? body.compatibleMaterialIds    : [];
    if ('compatiblePrintMethodIds' in body) updateData.compatiblePrintMethodIds = Array.isArray(body.compatiblePrintMethodIds) ? body.compatiblePrintMethodIds : [];

    if ('printMarginsMm' in body && body.printMarginsMm != null) updateData.printMarginsMm = n(body.printMarginsMm);
    if ('purchaseCostMdl' in body && body.purchaseCostMdl != null) updateData.purchaseCostMdl = n(body.purchaseCostMdl);
    if ('expectedLifetimePages' in body && body.expectedLifetimePages != null) updateData.expectedLifetimePages = Math.round(n(body.expectedLifetimePages)!);
    if ('electricityCostPerKwh' in body && body.electricityCostPerKwh != null) updateData.electricityCostPerKwh = n(body.electricityCostPerKwh);

    if (Array.isArray(body.speedProfiles)) updateData.speedProfiles = body.speedProfiles as unknown as Prisma.JsonArray;
    if (Array.isArray(body.maintenanceComponents)) updateData.maintenanceComponents = body.maintenanceComponents as unknown as Prisma.JsonArray;
    if (Array.isArray(body.tonerConsumables)) updateData.tonerConsumables = body.tonerConsumables as unknown as Prisma.JsonArray;

    if (rawMaintenanceHistory.length > 0) {
      const latestDate = new Date(Math.max(...rawMaintenanceHistory.map((record) => new Date(String(record.date ?? 0)).getTime()))).toISOString();
      updateData.lastMaintenance = new Date(latestDate);
      updateData.maintenanceHistory = {
        upsert: rawMaintenanceHistory.map((record) => ({
          where: { id: String(record.id ?? '') },
          update: {
            date: new Date(String(record.date)),
            type: normalizeMaintenanceType(String(record.type ?? 'Preventive')) as 'PREVENTIVE' | 'CORRECTIVE' | 'CALIBRATION' | 'REPAIR' | 'PART_REPLACEMENT' | 'INSPECTION',
            description: String(record.description ?? 'Maintenance record'),
            cost: record.cost != null ? Number(record.cost) : null,
            technician: record.technician ? String(record.technician) : null,
            notes: record.notes ? String(record.notes) : null,
          },
          create: {
            id: String(record.id ?? undefined),
            date: new Date(String(record.date)),
            type: normalizeMaintenanceType(String(record.type ?? 'Preventive')) as 'PREVENTIVE' | 'CORRECTIVE' | 'CALIBRATION' | 'REPAIR' | 'PART_REPLACEMENT' | 'INSPECTION',
            description: String(record.description ?? 'Maintenance record'),
            cost: record.cost != null ? Number(record.cost) : null,
            technician: record.technician ? String(record.technician) : null,
            notes: record.notes ? String(record.notes) : null,
          },
        })),
      };
    }

    // Normalize enum values
    if (body.equipmentType !== undefined) {
      updateData.equipmentType = normalizeEquipmentType(String(body.equipmentType));
    }
    if (body.status !== undefined) {
      updateData.status = body.status as MachineStatus;
    }

    if ('equipmentTypeCatalogItemId' in body) {
      updateData.equipmentTypeCatalogItemId =
        typeof body.equipmentTypeCatalogItemId === 'string' && body.equipmentTypeCatalogItemId.trim()
          ? body.equipmentTypeCatalogItemId
          : null;
    }

    const machine = await prisma.machine.update({
      where: { id },
      data: updateData,
    });

    const maintenanceHistory = await prisma.machineMaintenanceRecord.findMany({
      where: { machineId: id },
      orderBy: { date: 'desc' },
    });

    const materials = await loadMaterials(machine.compatibleMaterialIds);
    const printMethods = await loadPrintMethods(machine.compatiblePrintMethodIds);
    return NextResponse.json({
      ...serializeMachine({
        ...machine,
        maintenanceHistory,
      } as unknown as Record<string, unknown>),
      maintenanceHistory: maintenanceHistory.map((record) => ({
        ...record,
        cost: record.cost != null ? Number(record.cost) : null,
        date: record.date ? new Date(record.date).toISOString() : null,
      })),
      compatibleMaterials: materials,
      compatiblePrintMethods: printMethods,
    });
  } catch (error) {
    console.error('Error updating machine:', error);
    return NextResponse.json({ error: 'Failed to update machine' }, { status: 500 });
  }
}

// ─── DELETE /api/admin/machines/[id] ────────────────────────────────────────

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || session.user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    await prisma.machine.delete({ where: { id } });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting machine:', error);
    return NextResponse.json({ error: 'Failed to delete machine' }, { status: 500 });
  }
}
