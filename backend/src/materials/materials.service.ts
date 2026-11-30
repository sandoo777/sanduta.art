import { Injectable } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import {
  consumeMaterialForProductionJob,
  type ConsumeMaterialForProductionJobInput,
} from '../../../src/modules/materials/application/consumeMaterialForProductionJob';
import { createProductionJobConsumptionGateway } from '../../../src/modules/materials/infrastructure/prismaProductionJobConsumptionGateway';

const backendPool = new Pool({
  connectionString:
    process.env.TEST_DATABASE_URL ??
    process.env.DATABASE_URL ??
    'postgresql://postgres:password@127.0.0.1:5432/sanduta',
});

const prisma = new PrismaClient({ adapter: new PrismaPg(backendPool) });

@Injectable()
export class MaterialsService {
  async validateDelegatedUser(userId: string, email?: string | null) {
    const dbUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true, active: true },
    });

    if (!dbUser || !dbUser.active || !['ADMIN', 'MANAGER', 'OPERATOR'].includes(dbUser.role)) {
      return { ok: false as const, status: 403, error: 'Delegated identity role is no longer authorized for this operation.' };
    }

    if (dbUser.email && email && dbUser.email.toLowerCase() !== email.toLowerCase()) {
      return { ok: false as const, status: 403, error: 'Delegated identity email does not match the current account.' };
    }

    return { ok: true as const, user: dbUser };
  }

  async consumeMaterial(input: ConsumeMaterialForProductionJobInput) {
    return prisma.$transaction(async (tx) => {
      const gateway = createProductionJobConsumptionGateway(tx);
      return consumeMaterialForProductionJob(input, gateway);
    });
  }
}
