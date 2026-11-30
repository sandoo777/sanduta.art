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
import type { Request } from 'express';
import { verifyDelegatedIdentity } from '../shared/delegated-auth';
import { MaterialsService } from './materials.service';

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

type ConsumeMaterialBody = {
  materialId?: string;
  formatId?: string | null;
  width_mm?: number | string | null;
  height_mm?: number | string | null;
  length_mm?: number | string | null;
  quantity?: number | string | null;
  unit?: string | null;
};

@Controller('dev')
export class MaterialsController {
  constructor(private readonly materialsService: MaterialsService) {}

  @Post('production-jobs/:id/consume-material')
  @HttpCode(HttpStatus.CREATED)
  async consumeMaterial(
    @Param('id') id: string,
    @Body() body: ConsumeMaterialBody,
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
      throw new ForbiddenException('Material consumption delegation is limited to local loopback requests.');
    }

    let delegatedIdentity;
    try {
      delegatedIdentity = verifyDelegatedIdentity(request.headers, {
        allowedRoles: ['ADMIN', 'MANAGER', 'OPERATOR'],
        scope: 'materials-consumption',
        maxAgeMs: 60_000,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Missing or invalid delegated identity.';
      if (/forbidden|role|local loopback|limited to local loopback/i.test(message)) {
        throw new ForbiddenException(message);
      }
      throw new UnauthorizedException(message);
    }

    const accessCheck = await this.materialsService.validateDelegatedUser(
      delegatedIdentity.userId,
      delegatedIdentity.email,
    );

    if (!accessCheck.ok) {
      throw new ForbiddenException(accessCheck.error);
    }

    const result = await this.materialsService.consumeMaterial({
      jobId: id,
      materialId: String(body.materialId ?? '').trim(),
      formatId: body.formatId ?? null,
      width_mm: body.width_mm ?? null,
      height_mm: body.height_mm ?? null,
      length_mm: body.length_mm ?? null,
      quantity: body.quantity ?? null,
      unit: body.unit ?? null,
      actorUserId: delegatedIdentity.userId,
    });

    if (!result.ok) {
      if (result.status === 409) {
        throw new HttpException(result.payload, HttpStatus.CONFLICT);
      }

      const message = result.payload.errors[0]?.message ?? 'Material consumption failed';
      throw new HttpException({ error: message }, result.status);
    }

    return result;
  }
}
