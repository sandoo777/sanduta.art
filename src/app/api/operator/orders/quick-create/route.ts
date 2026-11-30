import { NextRequest, NextResponse } from 'next/server';
import { OrderChannel, OrderSource, Prisma, UserRole } from '@prisma/client';
import { requireRole } from '@/lib/auth-helpers';
import { prisma } from '@/lib/prisma';
import {
  buildOfflineIdempotencyMarker,
  buildOfflineOrderPayloadSignature,
  OfflineOrderLineInput,
  buildOfflineOrderLineDescription,
  calculateLineTotal,
  normalizeOfflineIdempotencyKey,
  normalizeOfflineChannel,
  parseOfflineIdempotencyMarker,
  validateOfflineOrderLine,
} from '@/modules/orders/offlineQuickOrder';

type QuickCreateUser = {
  id: string;
  email: string;
  role: UserRole;
};

function canReplayOrder(existingAssignedToUserId: string | null, user: QuickCreateUser): boolean {
  if (existingAssignedToUserId === user.id) {
    return true;
  }

  if (user.role === 'ADMIN' || user.role === 'MANAGER') {
    return true;
  }

  return false;
}

export async function POST(request: NextRequest) {
  const { user, error } = await requireRole(['OPERATOR', 'ADMIN', 'MANAGER']);
  if (error) {
    return error;
  }

  try {
    const body = await request.json();
    const customerId = typeof body?.customerId === 'string' ? body.customerId : '';
    const channel = normalizeOfflineChannel(body?.channel);
    const lines = Array.isArray(body?.items) ? (body.items as OfflineOrderLineInput[]) : [];
    const dueDate = typeof body?.dueDate === 'string' && body.dueDate.trim() ? new Date(body.dueDate) : null;
    const productionNotes = typeof body?.productionNotes === 'string' ? body.productionNotes.trim() : '';
    const requestIdempotencyKey = normalizeOfflineIdempotencyKey(request.headers.get('x-idempotency-key'));

    if (!customerId) {
      return NextResponse.json({ error: 'Customer is required.' }, { status: 400 });
    }

    if (!channel) {
      return NextResponse.json({ error: 'Channel must be WALK_IN, PHONE or EMAIL.' }, { status: 400 });
    }

    if (lines.length === 0) {
      return NextResponse.json({ error: 'At least one order line is required.' }, { status: 400 });
    }

    const lineErrors: string[] = [];
    lines.forEach((line, index) => {
      const issue = validateOfflineOrderLine(line, index);
      if (issue) {
        lineErrors.push(issue);
      }
    });

    if (lineErrors.length > 0) {
      return NextResponse.json({ error: 'Invalid order lines.', details: lineErrors }, { status: 400 });
    }

    const payloadSignature = requestIdempotencyKey
      ? buildOfflineOrderPayloadSignature({
          customerId,
          channel,
          dueDate: typeof body?.dueDate === 'string' ? body.dueDate : '',
          productionNotes,
          items: lines,
        })
      : null;

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
      },
    });

    if (!customer) {
      return NextResponse.json({ error: 'Customer not found.' }, { status: 404 });
    }

    const productIds = [...new Set(lines.map((line) => line.productId))];
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      include: {
        variants: {
          select: {
            id: true,
            name: true,
            price: true,
          },
        },
      },
    });

    const productMap = new Map(products.map((product) => [product.id, product]));
    const itemData: Array<{
      productId: string;
      variantId?: string;
      quantity: number;
      customDescription?: string;
      unitPrice: number;
      lineTotal: number;
    }> = [];

    let totalPrice = 0;

    for (const line of lines) {
      const product = productMap.get(line.productId);
      if (!product) {
        return NextResponse.json({ error: `Product ${line.productId} not found.` }, { status: 400 });
      }

      let unitPrice = Number(product.price ?? 0);

      if (line.variantId) {
        const variant = product.variants.find((candidate) => candidate.id === line.variantId);
        if (!variant) {
          return NextResponse.json({ error: `Variant ${line.variantId} not found.` }, { status: 400 });
        }
        unitPrice = Number(variant.price ?? 0);
      }

      if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
        return NextResponse.json({
          error: `Price is unavailable for product ${product.name}.`,
        }, { status: 409 });
      }

      const lineTotal = calculateLineTotal(unitPrice, line.quantity);
      totalPrice += lineTotal;

      itemData.push({
        productId: product.id,
        variantId: line.variantId || undefined,
        quantity: line.quantity,
        customDescription: buildOfflineOrderLineDescription(line),
        unitPrice,
        lineTotal,
      });
    }

    const internalNotes = [
      productionNotes ? `Obs productie: ${productionNotes}` : null,
      `Creat rapid de operator: ${user.email}`,
      requestIdempotencyKey && payloadSignature
        ? buildOfflineIdempotencyMarker(requestIdempotencyKey, payloadSignature)
        : null,
    ].filter(Boolean).join(' | ');

    const result = await prisma.$transaction(async (tx) => {
      if (requestIdempotencyKey && payloadSignature) {
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(hashtext(${`offline-quick-order:${requestIdempotencyKey}`}))
        `;

        const existingOrder = await tx.order.findFirst({
          where: {
            source: OrderSource.OFFLINE,
            internalNotes: {
              contains: `[offline-idempotency key=${requestIdempotencyKey};`,
            },
          },
          orderBy: { createdAt: 'desc' },
          include: {
            customer: {
              select: {
                id: true,
                name: true,
              },
            },
            orderItems: {
              select: {
                id: true,
                quantity: true,
                unitPrice: true,
                lineTotal: true,
                customDescription: true,
                product: {
                  select: {
                    id: true,
                    name: true,
                  },
                },
              },
            },
          },
        });

        if (existingOrder) {
          if (!canReplayOrder(existingOrder.assignedToUserId ?? null, user as QuickCreateUser)) {
            return {
              status: 403,
              payload: {
                error: 'Idempotency key was already used by a different user.',
                code: 'IDEMPOTENCY_KEY_FORBIDDEN',
              },
            };
          }

          const existingMarker = parseOfflineIdempotencyMarker(existingOrder.internalNotes);
          if (existingMarker && existingMarker.payloadSignature !== payloadSignature) {
            return {
              status: 409,
              payload: {
                error: 'The idempotency key was reused with a different payload.',
                code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
              },
            };
          }

          return {
            status: 200,
            payload: {
              replayed: true,
              orderId: existingOrder.id,
              orderNumber: existingOrder.orderNumber,
              totalPrice: Number(existingOrder.totalPrice),
              status: existingOrder.status,
              order: existingOrder,
            },
          };
        }
      }

      let createdOrder: Awaited<ReturnType<typeof tx.order.create>> | null = null;

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const orderNumber = `OFF-${Date.now()}`;

        try {
          createdOrder = await tx.order.create({
            data: {
              orderNumber,
              customerId: customer.id,
              customerName: customer.name,
              customerEmail: customer.email,
              customerPhone: customer.phone || undefined,
              source: OrderSource.OFFLINE,
              channel: channel as OrderChannel,
              status: 'PENDING',
              paymentStatus: 'PENDING',
              currency: 'MDL',
              totalPrice: Number(totalPrice.toFixed(2)),
              dueDate: dueDate && !Number.isNaN(dueDate.getTime()) ? dueDate : undefined,
              internalNotes: internalNotes || undefined,
              assignedToUserId: user.id,
              orderItems: {
                create: itemData,
              },
            },
            include: {
              customer: {
                select: {
                  id: true,
                  name: true,
                },
              },
              orderItems: {
                select: {
                  id: true,
                  quantity: true,
                  unitPrice: true,
                  lineTotal: true,
                  customDescription: true,
                  product: {
                    select: {
                      id: true,
                      name: true,
                    },
                  },
                },
              },
            },
          });
          break;
        } catch (createError) {
          if (
            createError instanceof Prisma.PrismaClientKnownRequestError &&
            createError.code === 'P2002' &&
            attempt < 4
          ) {
            continue;
          }

          throw createError;
        }
      }

      if (!createdOrder) {
        throw new Error('Failed to generate a unique offline order number.');
      }

      return {
        status: 201,
        payload: {
          replayed: false,
          orderId: createdOrder.id,
          orderNumber: createdOrder.orderNumber,
          totalPrice: Number(createdOrder.totalPrice),
          status: createdOrder.status,
          order: createdOrder,
        },
      };
    });

    return NextResponse.json(result.payload, { status: result.status });
  } catch (err) {
    if (err instanceof Error && err.message.includes('Idempotency key')) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }

    console.error('Operator quick order create failed', err);
    return NextResponse.json({ error: 'Failed to create order.' }, { status: 500 });
  }
}
