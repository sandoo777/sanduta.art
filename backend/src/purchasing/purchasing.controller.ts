import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import type { Request } from 'express';
import { verifyDelegatedIdentity } from '../shared/delegated-auth';
import { PurchasingService } from './purchasing.service';
import {
  computeReceiptPayloadHash,
  normalizeReceiptLines,
} from '../../../src/modules/purchasing/application/receiptCommandIdentity';

const backendPool = new Pool({
  connectionString:
    process.env.TEST_DATABASE_URL ??
    process.env.DATABASE_URL ??
    'postgresql://postgres:password@127.0.0.1:5432/sanduta',
});

const prisma = new PrismaClient({ adapter: new PrismaPg(backendPool) });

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

type PurchaseOrderReceivingBody = {
  receivedQuantities?: Array<{ materialId?: string; quantity?: number | string; unit?: string | null }>;
  actorUserId?: string;
};

@Controller('dev')
export class PurchasingController {
  constructor(private readonly purchasingService: PurchasingService) {}

  @Post('purchase-orders/:id/receive')
  @HttpCode(HttpStatus.OK)
  async receivePurchaseOrder(
    @Param('id') id: string,
    @Body() body: PurchaseOrderReceivingBody,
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
      throw new ForbiddenException('Purchase receiving delegation is limited to local loopback requests.');
    }

    const normalizedLines = normalizeReceiptLines(
      (Array.isArray(body.receivedQuantities) ? body.receivedQuantities : []).map((item) => ({
        materialId: item?.materialId,
        quantity: item?.quantity,
        unit: item?.unit,
      })),
    );
    const payloadHash = computeReceiptPayloadHash(normalizedLines);

    let delegatedIdentity;
    try {
      delegatedIdentity = verifyDelegatedIdentity(request.headers, {
        allowedRoles: ['ADMIN', 'MANAGER', 'OPERATOR'],
        scope: 'purchase-receiving',
        maxAgeMs: 60_000,
        expectedCommand: {
          resourceId: id,
          method: 'POST',
          payloadHash,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Missing or invalid delegated identity.';
      if (/forbidden|role|local loopback|limited to local loopback/i.test(message)) {
        throw new ForbiddenException(message);
      }
      throw new UnauthorizedException(message);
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

    const receivedQuantities = (Array.isArray(body.receivedQuantities) ? body.receivedQuantities : []).map((item) => ({
      materialId: String(item?.materialId ?? '').trim(),
      quantity: item?.quantity ?? 0,
      unit: item?.unit ?? 'unit',
    }));

    const result = await this.purchasingService.receivePurchaseOrder({
      purchaseOrderId: id,
      actorUserId: delegatedIdentity.userId,
      receivedQuantities,
      commandIdentity: delegatedIdentity.command
        ? {
            commandId: delegatedIdentity.command.commandId,
            scope: 'purchase-receiving',
            audience: 'sanduta-art-backend',
            method: delegatedIdentity.command.method as 'POST',
            resourceId: delegatedIdentity.command.resourceId,
            payloadHash: delegatedIdentity.command.payloadHash,
          }
        : undefined,
    });

    if (!result.ok) {
      throw new HttpException({ error: result.error }, result.status);
    }

    return {
      ok: true,
      item: {
        id: result.purchaseOrder.id,
        status: result.purchaseOrder.status,
      },
      replayed: result.replayed ?? false,
    };
  }
}
