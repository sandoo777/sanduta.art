import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { EQUIPMENT_TYPE_CATALOG } from './equipmentTypeCatalog';

export const equipmentTypeCreateSchema = z.object({
  code: z.string().trim().min(1).max(100).regex(/^[a-zA-Z0-9._-]+$/, 'Code poate conține litere, cifre, ., _ și -'),
  name: z.string().trim().min(1).max(150),
  description: z.string().trim().max(2000).nullable().optional(),
  parentId: z.string().trim().min(1).nullable().optional(),
  kind: z.enum(['FAMILY', 'GROUP', 'EQUIPMENT_TYPE']),
  sortOrder: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
}).strict();

export const equipmentTypeUpdateSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  parentId: z.string().trim().min(1).nullable().optional(),
  kind: z.enum(['FAMILY', 'GROUP', 'EQUIPMENT_TYPE']).optional(),
  sortOrder: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
  archivedAt: z.string().datetime().nullable().optional(),
}).strict();

export class EquipmentTypeCatalogValidationError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

async function resolveCatalogItemRef(ref: string) {
  return prisma.equipmentTypeCatalogItem.findFirst({
    where: { OR: [{ id: ref }, { code: ref }] },
  });
}

export async function ensureNoCatalogCycle(id: string, parentId: string | null) {
  if (!parentId) return;
  if (id === parentId) {
    throw new EquipmentTypeCatalogValidationError('Un tip nu poate fi propriul părinte.', 400);
  }

  let currentId: string | null = parentId;
  const visited = new Set<string>([id]);

  while (currentId) {
    if (visited.has(currentId)) {
      throw new EquipmentTypeCatalogValidationError('Mutarea ar crea o relație circulară.', 400);
    }
    visited.add(currentId);

    const parent = await prisma.equipmentTypeCatalogItem.findUnique({
      where: { id: currentId },
      select: { parentId: true },
    });
    if (!parent) {
      throw new EquipmentTypeCatalogValidationError('Părintele selectat nu există.', 400);
    }
    currentId = parent.parentId;
  }
}

export async function listEquipmentTypeCatalog() {
  return prisma.equipmentTypeCatalogItem.findMany({
    orderBy: [{ parentId: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
  });
}

export async function importInitialEquipmentTypeCatalog() {
  return prisma.$transaction(async (tx) => {
    let imported = 0;

    for (const node of EQUIPMENT_TYPE_CATALOG) {
      const siblings = EQUIPMENT_TYPE_CATALOG.filter((candidate) => candidate.parentId === node.parentId);
      const sortOrder = siblings.findIndex((candidate) => candidate.id === node.id);

      const existing = await tx.equipmentTypeCatalogItem.findUnique({ where: { code: node.id } });
      if (!existing) {
        await tx.equipmentTypeCatalogItem.create({
          data: {
            id: node.id,
            code: node.id,
            name: node.name,
            description: node.description ?? null,
            parentId: node.parentId,
            sortOrder,
            isActive: true,
            kind: getInitialCatalogKind(node),
          },
        });
        imported += 1;
      }
    }

    return { imported, total: EQUIPMENT_TYPE_CATALOG.length };
  });
}

export async function createEquipmentTypeCatalogItem(body: unknown) {
  const parsed = equipmentTypeCreateSchema.safeParse(body);
  if (!parsed.success) {
    throw new EquipmentTypeCatalogValidationError(parsed.error.issues[0]?.message ?? 'Date invalide');
  }

  const data = parsed.data;
  const existing = await prisma.equipmentTypeCatalogItem.findUnique({ where: { code: data.code } });
  if (existing) {
    throw new EquipmentTypeCatalogValidationError('Codul există deja.', 409);
  }

  let normalizedCreateParentId: string | null = null;
  if (data.parentId) {
    const parent = await resolveCatalogItemRef(data.parentId);
    if (!parent) {
      throw new EquipmentTypeCatalogValidationError('Părintele selectat nu există.', 400);
    }
    if (parent.kind === 'EQUIPMENT_TYPE') {
      throw new EquipmentTypeCatalogValidationError('Un tip echipament nu poate fi folosit ca părinte.', 400);
    }
    if (parent.kind === null) {
      throw new EquipmentTypeCatalogValidationError('Clasificarea părintelui trebuie setată înainte de utilizare.', 400);
    }
    normalizedCreateParentId = parent.id;
  }

  return prisma.equipmentTypeCatalogItem.create({
    data: {
      code: data.code,
      name: data.name,
      description: data.description ?? null,
      parentId: normalizedCreateParentId,
      sortOrder: data.sortOrder ?? 0,
      isActive: data.isActive ?? true,
      kind: data.kind,
    },
  });
}

export async function updateEquipmentTypeCatalogItem(id: string, body: unknown) {
  const parsed = equipmentTypeUpdateSchema.safeParse(body);
  if (!parsed.success) {
    throw new EquipmentTypeCatalogValidationError(parsed.error.issues[0]?.message ?? 'Date invalide');
  }

  const data = parsed.data;
  const existing = await resolveCatalogItemRef(id);
  if (!existing) {
    throw new EquipmentTypeCatalogValidationError('Tipul de echipament nu există.', 404);
  }

  if (data.parentId !== undefined) {
    const parent = data.parentId ? await resolveCatalogItemRef(data.parentId) : null;
    if (data.parentId && !parent) {
      throw new EquipmentTypeCatalogValidationError('Părintele selectat nu există.', 400);
    }
    if (parent.kind === 'EQUIPMENT_TYPE') {
      throw new EquipmentTypeCatalogValidationError('Un tip echipament nu poate fi folosit ca părinte.', 400);
    }
    if (parent.kind === null) {
      throw new EquipmentTypeCatalogValidationError('Clasificarea părintelui trebuie setată înainte de utilizare.', 400);
    }
    await ensureNoCatalogCycle(existing.id, parent?.id ?? null);
  }

  const archivedAt = data.archivedAt !== undefined
    ? (data.archivedAt ? new Date(data.archivedAt) : null)
    : undefined;

  const normalizedParentId = data.parentId === undefined
    ? undefined
    : data.parentId
      ? (await resolveCatalogItemRef(data.parentId))?.id ?? null
      : null;

  return prisma.equipmentTypeCatalogItem.update({
    where: { id: existing.id },
    data: {
      name: data.name,
      description: data.description,
      parentId: normalizedParentId,
      sortOrder: data.sortOrder,
      isActive: data.isActive,
      archivedAt,
      kind: data.kind,
    },
  });
}

export async function archiveEquipmentTypeCatalogItem(id: string) {
  const existing = await resolveCatalogItemRef(id);
  if (!existing) {
    throw new EquipmentTypeCatalogValidationError('Tipul de echipament nu există.', 404);
  }

  return prisma.equipmentTypeCatalogItem.update({
    where: { id: existing.id },
    data: { isActive: false, archivedAt: new Date() },
  });
}

function getInitialCatalogKind(node: (typeof EQUIPMENT_TYPE_CATALOG)[number]) {
  if (node.kind === 'family') return 'FAMILY' as const;
  if (node.kind === 'type') return 'EQUIPMENT_TYPE' as const;
  return 'GROUP' as const;
}
