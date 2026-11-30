import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next-auth', () => ({
  getServerSession: vi.fn(async () => ({
    user: {
      id: 'admin-user-id',
      role: 'ADMIN',
      email: 'admin@test.local',
    },
  })),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    material: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    printMethod: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    machine: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    machineMaintenanceRecord: {
      findMany: vi.fn(),
    },
  },
}));

import { GET, PATCH } from '@/app/api/admin/machines/[id]/route';
import { prisma } from '@/lib/prisma';

describe('PATCH /api/admin/machines/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('updates a machine and returns JSON payload', async () => {
    vi.mocked(prisma.material.count).mockResolvedValue(1);
    vi.mocked(prisma.machine.update).mockResolvedValue({
      id: 'machine-1',
      name: 'Updated Machine',
      type: 'Digital Color',
      equipmentType: 'DIGITAL_COLOR',
      status: 'BUSY',
      active: true,
      compatibleMaterialIds: ['material-1'],
      costPerHour: null,
      speedM2PerHour: null,
      inkPerM2: null,
      materialPerM2: null,
      headAmortPerM2: null,
      printerAmortPerM2: null,
      maintCostPerM2: null,
      operatorCostPerHour: null,
      energyConsumptionKw: null,
      costClickColor: null,
      costClickBW: null,
      servicePerClick: null,
    } as never);
    vi.mocked(prisma.machineMaintenanceRecord.findMany).mockResolvedValue([]);
    vi.mocked(prisma.material.findMany).mockResolvedValue([
      { id: 'material-1', name: 'PVC', unit: 'm2' },
    ] as never);
    vi.mocked(prisma.printMethod.findMany).mockResolvedValue([] as never);

    const req = new NextRequest('http://localhost/api/admin/machines/machine-1', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Updated Machine',
        equipmentType: 'DIGITAL_COLOR',
        status: 'BUSY',
        compatibleMaterialIds: ['material-1'],
      }),
    });

    const res = await PATCH(req, { params: Promise.resolve({ id: 'machine-1' }) });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.name).toBe('Updated Machine');
    expect(body.status).toBe('BUSY');
    expect(prisma.machine.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'machine-1' },
      })
    );
  });

  it('persists compatiblePrintMethodIds on update', async () => {
    vi.mocked(prisma.material.count).mockResolvedValue(1);
    vi.mocked(prisma.printMethod.count).mockResolvedValue(1 as never);
    vi.mocked(prisma.machine.update).mockResolvedValue({
      id: 'machine-2',
      name: 'Machine 2',
      type: 'Digital Color',
      equipmentType: 'DIGITAL_COLOR',
      status: 'AVAILABLE',
      active: true,
      compatibleMaterialIds: ['material-1'],
      compatiblePrintMethodIds: ['print-method-1'],
      costPerHour: null,
      speedM2PerHour: null,
      inkPerM2: null,
      materialPerM2: null,
      headAmortPerM2: null,
      printerAmortPerM2: null,
      maintCostPerM2: null,
      operatorCostPerHour: null,
      energyConsumptionKw: null,
      costClickColor: null,
      costClickBW: null,
      servicePerClick: null,
    } as never);
    vi.mocked(prisma.machineMaintenanceRecord.findMany).mockResolvedValue([]);
    vi.mocked(prisma.material.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.printMethod.findMany).mockResolvedValue([
      { id: 'print-method-1', name: 'UV', type: 'UV' },
    ] as never);

    const req = new NextRequest('http://localhost/api/admin/machines/machine-2', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Machine 2',
        equipmentType: 'DIGITAL_COLOR',
        compatibleMaterialIds: ['material-1'],
        compatiblePrintMethodIds: ['print-method-1'],
      }),
    });

    const res = await PATCH(req, { params: Promise.resolve({ id: 'machine-2' }) });

    expect(res.status).toBe(200);
    expect(prisma.machine.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'machine-2' },
        data: expect.objectContaining({
          compatiblePrintMethodIds: ['print-method-1'],
        }),
      })
    );
  });

  it('returns persisted speedProfiles and maintenanceComponents from machine detail GET', async () => {
    vi.mocked(prisma.machine.findUnique).mockResolvedValue({
      id: 'machine-get-json',
      name: 'JSON Machine',
      type: 'Digital Color',
      equipmentType: 'DIGITAL_COLOR',
      status: 'AVAILABLE',
      active: true,
      compatibleMaterialIds: [],
      compatiblePrintMethodIds: [],
      speedProfiles: [{ minWeight: 0, maxWeight: 120, speedPpm: 80 }],
      maintenanceComponents: [{ name: 'Drum', cost: 2400, expectedLifetimePages: 120000 }],
      tonerConsumables: [{ type: 'Black', cost: 1000, yieldPages: 20000 }],
    } as never);
    vi.mocked(prisma.machineMaintenanceRecord.findMany).mockResolvedValue([]);
    vi.mocked(prisma.material.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.printMethod.findMany).mockResolvedValue([] as never);

    const res = await GET(new NextRequest('http://localhost/api/admin/machines/machine-get-json'), {
      params: Promise.resolve({ id: 'machine-get-json' }),
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.speedProfiles).toEqual([{ minWeight: 0, maxWeight: 120, speedPpm: 80 }]);
    expect(body.maintenanceComponents).toEqual([{ name: 'Drum', cost: 2400, expectedLifetimePages: 120000 }]);
    expect(body.tonerConsumables).toEqual([{ type: 'Black', cost: 1000, yieldPages: 20000 }]);
  });

  it('persists speedProfiles and maintenanceComponents only when arrays are supplied', async () => {
    vi.mocked(prisma.machine.update).mockResolvedValue({
      id: 'machine-json',
      name: 'JSON Machine',
      type: 'Digital Color',
      equipmentType: 'DIGITAL_COLOR',
      status: 'AVAILABLE',
      active: true,
      compatibleMaterialIds: [],
      compatiblePrintMethodIds: [],
      speedProfiles: [{ minWeight: 0, maxWeight: 120, speedPpm: 80 }],
      maintenanceComponents: [{ name: 'Drum', cost: 2400, expectedLifetimePages: 120000 }],
      tonerConsumables: [{ type: 'Black', cost: 1000, yieldPages: 20000 }],
    } as never);
    vi.mocked(prisma.machineMaintenanceRecord.findMany).mockResolvedValue([]);
    vi.mocked(prisma.material.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.printMethod.findMany).mockResolvedValue([] as never);

    const req = new NextRequest('http://localhost/api/admin/machines/machine-json', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'JSON Machine',
        speedProfiles: [{ minWeight: 0, maxWeight: 120, speedPpm: 80 }],
        maintenanceComponents: [{ name: 'Drum', cost: 2400, expectedLifetimePages: 120000 }],
        tonerConsumables: [{ type: 'Black', cost: 1000, yieldPages: 20000 }],
      }),
    });

    const res = await PATCH(req, { params: Promise.resolve({ id: 'machine-json' }) });

    expect(res.status).toBe(200);
    expect(prisma.machine.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          speedProfiles: [{ minWeight: 0, maxWeight: 120, speedPpm: 80 }],
          maintenanceComponents: [{ name: 'Drum', cost: 2400, expectedLifetimePages: 120000 }],
          tonerConsumables: [{ type: 'Black', cost: 1000, yieldPages: 20000 }],
        }),
      })
    );

    vi.mocked(prisma.machine.update).mockClear();

    const missingArraysReq = new NextRequest('http://localhost/api/admin/machines/machine-json', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'JSON Machine Updated Name' }),
    });

    await PATCH(missingArraysReq, { params: Promise.resolve({ id: 'machine-json' }) });

    const updateCall = vi.mocked(prisma.machine.update).mock.calls.at(-1)?.[0] as { data?: Record<string, unknown> };
    expect(updateCall?.data).not.toHaveProperty('speedProfiles');
    expect(updateCall?.data).not.toHaveProperty('maintenanceComponents');
    expect(updateCall?.data).not.toHaveProperty('tonerConsumables');
  });
});
