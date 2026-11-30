import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { OrderStatus, Prisma } from "@prisma/client";
import { authOptions } from "@/modules/auth/nextauth";
import { prisma } from "@/lib/prisma";

function normalizeOutsourceJob<T extends {
  printMethod?: { isOutsourced?: boolean | null; markup?: number | string | null } | null;
  outsourcedCost?: number | string | null;
  outsourcedProfit?: number | string | null;
  estimatedCost?: number | string | null;
}>(job: T): T {
  if (!job?.printMethod?.isOutsourced) {
    return {
      ...job,
      estimatedCost: Number(job.estimatedCost ?? 0),
    };
  }

  const supplierCost = Number(job.outsourcedCost ?? 0);
  const storedProfit = Number(job.outsourcedProfit ?? 0);
  const markupPercent = Number(job.printMethod?.markup ?? 0);
  const normalizedProfit = storedProfit > 0 ? storedProfit : supplierCost * (markupPercent / 100);

  return {
    ...job,
    estimatedCost: supplierCost,
    outsourcedProfit: normalizedProfit,
  };
}

/**
 * GET /api/admin/orders
 * List all orders with pagination and filters
 */
export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session || (session.user.role !== "ADMIN" && session.user.role !== "MANAGER")) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    // Pagination parameters
    const { searchParams } = new URL(req.url);
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '20');
    const skip = (page - 1) * limit;

    // Filter parameters
    const status = searchParams.get('status');
    const search = searchParams.get('search');
    const assignedTo = searchParams.get('assignedTo');
    const deadline = searchParams.get('deadline');

    const now = new Date();
    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);

    // Build where clause with the real Prisma contract
    const where: Prisma.OrderWhereInput = {};
    if (status && Object.values(OrderStatus).includes(status as OrderStatus)) {
      where.status = status as OrderStatus;
    }
    if (assignedTo === 'unassigned') {
      where.assignedToUserId = null;
    } else if (assignedTo) {
      where.assignedToUserId = assignedTo;
    }
    if (deadline === 'overdue') {
      where.dueDate = { lt: now };
      if (!status) {
        where.status = { notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] };
      }
    } else if (deadline === 'today') {
      const startOfToday = new Date(now);
      startOfToday.setHours(0, 0, 0, 0);
      where.dueDate = { gte: startOfToday, lte: endOfToday };
    } else if (deadline === 'upcoming') {
      where.dueDate = { gt: endOfToday };
    } else if (deadline === 'no_due') {
      where.dueDate = null;
    }
    if (search) {
      where.OR = [
        { id: { contains: search, mode: 'insensitive' } },
        { orderNumber: { contains: search, mode: 'insensitive' } },
        { customerName: { contains: search, mode: 'insensitive' } },
        { customerEmail: { contains: search, mode: 'insensitive' } },
        { customerPhone: { contains: search, mode: 'insensitive' } },
        { customer: { name: { contains: search, mode: 'insensitive' } } },
        { customer: { phone: { contains: search, mode: 'insensitive' } } },
      ];
    }

    // Get total count for pagination
    const totalCount = await prisma.order.count({ where });

    // Get orders with pagination
    const orders = await prisma.order.findMany({
      where,
      include: {
        customer: true,
        assignedTo: {
          select: { id: true, name: true, email: true },
        },
        orderItems: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                price: true,
                printMethodId: true,
                materialId: true,
                isOutsourced: true,
                saleUnit: true,
                pricePerM2: true,
                pricePerUnit: true,
                minOrderQty: true,
                pricing: true,
              },
            },
          },
        },
        files: true,
        productionJobs: {
          select: {
            id: true,
            name: true,
            status: true,
            estimatedMinutes: true,
            estimatedCost: true,
            outsourcedCost: true,
            outsourcedProfit: true,
            product: {
              select: {
                id: true,
                name: true,
                saleUnit: true,
              },
            },
            printMethod: {
              select: {
                id: true,
                name: true,
                isOutsourced: true,
                termenFurnizor: true,
                markup: true,
              },
            },
            machine: {
              select: { id: true, name: true, equipmentType: true, status: true },
            },
            materialUsages: {
              select: {
                id: true,
                quantity: true,
                unit: true,
                wastePercent: true,
                totalUsed: true,
                cost: true,
                createdAt: true,
                material: {
                  select: {
                    id: true,
                    name: true,
                    category: { select: { id: true, name: true } },
                    salePrice: true,
                    purchasePrice: true,
                  },
                },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
        _count: {
          select: {
            orderItems: true,
            files: true,
            productionJobs: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      skip,
      take: limit,
    });

    const normalizedOrders = (orders as any[]).map((order) => ({
      ...order,
      productionJobs: (order.productionJobs ?? []).map((job: any) => normalizeOutsourceJob({
        ...job,
        printMethod: job.printMethod ? {
          ...job.printMethod,
          markup: job.printMethod.markup == null ? null : Number(job.printMethod.markup),
        } : null,
        estimatedCost: job.estimatedCost == null ? null : Number(job.estimatedCost),
        outsourcedCost: job.outsourcedCost == null ? null : Number(job.outsourcedCost),
        outsourcedProfit: job.outsourcedProfit == null ? null : Number(job.outsourcedProfit),
      })),
    }));

    return NextResponse.json({
      orders: normalizedOrders,
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit),
        hasNextPage: page < Math.ceil(totalCount / limit),
        hasPreviousPage: page > 1,
      },
    });
  } catch (error) {
    console.error("Error fetching orders:", error);
    return NextResponse.json(
      { error: "Failed to fetch orders" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/orders
 * Create a new order
 *
 * Body:
 * {
 *   customerId: string,
 *   source: "ONLINE" | "OFFLINE",
 *   channel: "WEB" | "PHONE" | "WALK_IN" | "EMAIL",
 *   items: [
 *     {
 *       productId: string,
 *       variantId?: string,
 *       quantity: number,
 *       customDescription?: string
 *     }
 *   ],
 *   dueDate?: string
 * }
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    if (!session || (session.user.role !== "ADMIN" && session.user.role !== "MANAGER")) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { customerId, source, channel, items, dueDate } = body;

    // Validations
    if (!customerId) {
      return NextResponse.json(
        { error: "Customer is required" },
        { status: 400 }
      );
    }

    if (!items || items.length === 0) {
      return NextResponse.json(
        { error: "At least one item is required" },
        { status: 400 }
      );
    }

    // Check if customer exists
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
    });

    if (!customer) {
      return NextResponse.json(
        { error: "Customer not found" },
        { status: 400 }
      );
    }

    // Verify all products exist and get their prices
    let totalPrice = 0;
    const orderItemsData = [];

    for (const item of items) {
      if (!item.productId || !item.quantity || item.quantity <= 0) {
        return NextResponse.json(
          { error: "Product ID and valid quantity required for each item" },
          { status: 400 }
        );
      }

      const product = await prisma.product.findUnique({
        where: { id: item.productId },
        include: {
          variants: {
            where: item.variantId ? { id: item.variantId } : undefined,
          },
        },
      });

      if (!product) {
        return NextResponse.json(
          { error: `Product ${item.productId} not found` },
          { status: 400 }
        );
      }

      // Get unit price from variant or product
      let unitPrice = Number(product.price) || 0;
      if (item.variantId) {
        const variant = product.variants.find((v) => v.id === item.variantId);
        if (!variant) {
          return NextResponse.json(
            { error: `Variant ${item.variantId} not found` },
            { status: 400 }
          );
        }
        unitPrice = Number(variant.price);
      }

      const lineTotal = unitPrice * item.quantity;
      totalPrice += lineTotal;

      orderItemsData.push({
        productId: item.productId,
        variantId: item.variantId || undefined,
        quantity: item.quantity,
        customDescription: item.customDescription || undefined,
        unitPrice,
        lineTotal,
      });
    }

    // Create order with items
    const order = await prisma.order.create({
      data: {
        customerId,
        customerName: customer.name,
        customerEmail: customer.email || "",
        customerPhone: customer.phone || undefined,
        source: source || "ONLINE",
        channel: channel || "WEB",
        status: "PENDING",
        paymentStatus: "PENDING",
        totalPrice,
        currency: "MDL",
        dueDate: dueDate ? new Date(dueDate) : undefined,
        orderItems: {
          create: orderItemsData,
        },
      },
      include: {
        customer: true,
        orderItems: {
          include: {
            product: {
              select: { id: true, name: true },
            },
          },
        },
        files: true,
      },
    });

    return NextResponse.json(order, { status: 201 });
  } catch (error) {
    console.error("Error creating order:", error);
    return NextResponse.json(
      { error: "Failed to create order" },
      { status: 500 }
    );
  }
}
