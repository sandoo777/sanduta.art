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
import { OrderStatus } from '@prisma/client';
import type { Request } from 'express';

import { verifyDelegatedIdentity } from '../shared/delegated-auth';
import { OrdersService } from './orders.service';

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

type OrderStatusTransitionBody = {
  status?: string;
};

@Controller('dev')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Patch('orders/:id/status')
  @HttpCode(HttpStatus.OK)
  async transitionStatus(
    @Param('id') id: string,
    @Body() body: OrderStatusTransitionBody,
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
      throw new ForbiddenException('Orders lifecycle delegation is limited to local loopback requests.');
    }

    let delegatedIdentity;
    try {
      delegatedIdentity = verifyDelegatedIdentity(request.headers, {
        allowedRoles: ['ADMIN', 'MANAGER'],
        scope: 'orders-lifecycle',
        maxAgeMs: 60_000,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Missing or invalid delegated identity.';
      if (/forbidden|role|local loopback|limited to local loopback/i.test(message)) {
        throw new ForbiddenException(message);
      }
      throw new UnauthorizedException(message);
    }

    const accessCheck = await this.ordersService.validateDelegatedUser(
      delegatedIdentity.userId,
      delegatedIdentity.email,
    );

    if (!accessCheck.ok) {
      throw new ForbiddenException(accessCheck.error);
    }

    const statusValue = String(body?.status ?? '').trim();
    if (!statusValue || !(statusValue in OrderStatus)) {
      throw new HttpException({ error: 'Invalid order status' }, HttpStatus.BAD_REQUEST);
    }

    const result = await this.ordersService.transitionStatus({
      orderId: id,
      status: statusValue as OrderStatus,
    });

    if (!result.ok) {
      throw new HttpException({ error: result.error }, result.status);
    }

    return result.order;
  }
}
