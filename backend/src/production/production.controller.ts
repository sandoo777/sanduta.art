import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Patch,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import type { Request } from 'express';
import { verifyDelegatedIdentity } from '../shared/delegated-auth';
import { ProductionService } from './production.service';

const backendPool = new Pool({
  connectionString:
    process.env.TEST_DATABASE_URL ??
    process.env.DATABASE_URL ??
    'postgresql://postgres:password@127.0.0.1:5432/sanduta',
});

const prisma = new PrismaClient({ adapter: new PrismaPg(backendPool) });

type ProductionStatusTransitionValue =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'ON_HOLD'
  | 'COMPLETED'
  | 'CANCELED';

type ProductionStatusTransitionBody = {
  nextStatus: ProductionStatusTransitionValue;
  actorUserId?: string;
  machineId?: string | null;
  printMethodId?: string | null;
  materialId?: string | null;
  assignedToId?: string | null;
};

function isLocalLoopbackAddress(remoteAddress?: string): boolean {
  if (!remoteAddress) {
    return false;
  }

  const normalized = remoteAddress.trim();
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1' ||
    normalized.startsWith('::ffff:127.0.0.1:') ||
    normalized.startsWith('127.0.0.1:')
  );
}

@Controller('dev')
export class ProductionController {
  constructor(private readonly productionService: ProductionService) {}

  @Patch('production-jobs/:id/status')
  @HttpCode(HttpStatus.OK)
  async transitionStatus(
    @Param('id') id: string,
    @Body() body: ProductionStatusTransitionBody,
    @Req() request: Request,
  ) {
    if (process.env.NODE_ENV === 'production') {
      throw new ForbiddenException('This pilot endpoint is disabled in production.');
    }

    const forwardedFor = request.headers['x-forwarded-for'];
    const forwardedValue = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor;
    const remoteAddress = request.ip ?? request.socket?.remoteAddress ?? '';
    const isLocalRequest =
      isLocalLoopbackAddress(remoteAddress) ||
      (forwardedValue ? isLocalLoopbackAddress(forwardedValue) : false);

    if (!isLocalRequest) {
      throw new ForbiddenException('Production lifecycle delegation is limited to local loopback requests.');
    }

    let delegatedIdentity;
    try {
      delegatedIdentity = verifyDelegatedIdentity(request.headers, {
        allowedRoles: ['ADMIN', 'MANAGER', 'OPERATOR'],
        scope: 'production-lifecycle',
        maxAgeMs: 60_000,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Missing or invalid delegated identity.';
      if (/forbidden|role|local loopback|limited to local loopback/i.test(message)) {
        throw new ForbiddenException(message);
      }
      throw new UnauthorizedException(message);
    }

    if (!body?.nextStatus) {
      throw new HttpException({ error: 'nextStatus is required' }, HttpStatus.BAD_REQUEST);
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: delegatedIdentity.userId },
      select: { id: true, email: true, role: true, active: true },
    });

    if (!dbUser || !dbUser.active || !['ADMIN', 'MANAGER', 'OPERATOR'].includes(dbUser.role)) {
      throw new ForbiddenException('Delegated identity role is no longer authorized for this operation.');
    }

    if (dbUser.email && delegatedIdentity.email && dbUser.email.toLowerCase() !== delegatedIdentity.email.toLowerCase()) {
      throw new ForbiddenException('Delegated identity email does not match the current account.');
    }

    const nextStatus = body.nextStatus as ProductionStatusTransitionValue;

    const result = await this.productionService.transitionStatus({
      jobId: id,
      nextStatus,
      actorUserId: delegatedIdentity.userId,
      machineId: body.machineId ?? undefined,
      printMethodId: body.printMethodId ?? undefined,
      materialId: body.materialId ?? undefined,
      assignedToId: body.assignedToId ?? undefined,
    });

    if (!result.ok) {
      throw new HttpException({ error: result.error }, result.status);
    }

    return result.job;
  }
}
