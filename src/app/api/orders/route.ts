import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withAuth } from '@/lib/auth-middleware';
import { rateLimit, RATE_LIMITS } from '@/lib/rate-limit';
import { sendOrderEmails, OrderEmailData } from '@/lib/email';
import { logger, logApiError } from '@/lib/logger';
import { logAuditAction, AUDIT_ACTIONS } from '@/lib/audit-log';

export const GET = withAuth(
  async (request: NextRequest, { user }) => {
    console.log('🔍 ORDERS API: GET request started', { userId: user?.id });
    
    try {
      console.log('🔍 ORDERS API: Checking rate limit...');
      // Rate limiting
      const rateLimitResult = await rateLimit(request, RATE_LIMITS.API_GENERAL);
      if (!rateLimitResult.allowed) {
        console.log('❌ ORDERS API: Rate limit exceeded');
        return NextResponse.json(
          { error: rateLimitResult.error },
          { status: 429 }
        );
      }

      console.log('🔍 ORDERS API: Rate limit OK, fetching orders...');
      logger.info('API:Orders', 'Fetching user orders', { userId: user.id });

      // Fetch user's orders
      const orders = await prisma.order.findMany({
        where: { userId: user.id },
        include: {
          orderItems: {
            include: {
              product: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      console.log(`✅ ORDERS API: Successfully fetched ${orders.length} orders`);
      logger.info('API:Orders', `Fetched ${orders.length} orders`, { userId: user.id });

      return NextResponse.json({ orders });
    } catch (error) {
      console.error('❌ ORDERS API ERROR:', error);
      logApiError('API:Orders', error, { action: 'fetch_orders' });
      return NextResponse.json(
        { error: 'Failed to fetch orders. Please try again later.' },
        { status: 500 }
      );
    }
  }
);

export const POST = withAuth(
  async (request: NextRequest, { user }) => {
    try {
      // Rate limiting strict pentru crearea de comenzi
      const rateLimitResult = await rateLimit(request, RATE_LIMITS.API_STRICT);
      if (!rateLimitResult.allowed) {
        return NextResponse.json(
          { error: rateLimitResult.error },
          { status: 429 }
        );
      }

      logger.info('API:Orders', 'Creating new order', { userId: user.id });
    
    const body = await request.json();
    const { 
      products, 
      total, 
      customer_name, 
      customer_email, 
      customer_phone,
      userId,
      payment_method,
      delivery_method,
      delivery_address,
      city,
      novaposhta_warehouse,
      tracking_number,
    } = body;

    if (!products || !total || !customer_name || !customer_email) {
      logger.warn('API:Orders', 'Missing required fields', { 
        hasProducts: !!products, 
        hasTotal: !!total, 
        hasName: !!customer_name, 
        hasEmail: !!customer_email 
      });
      return NextResponse.json(
        { error: 'Missing required fields: products, total, name, and email are required' },
        { status: 400 }
      );
    }

    if (!Array.isArray(products) || products.length === 0) {
      logger.warn('API:Orders', 'Invalid products array');
      return NextResponse.json({ error: 'Cart is empty or invalid' }, { status: 400 });
    }

    // Create order
    const order = await prisma.order.create({
      data: {
        totalPrice: total,
        customerName: customer_name,
        customerEmail: customer_email,
        customerPhone: customer_phone,
        userId,
        status: "PENDING",
        paymentStatus: 'PENDING',
        deliveryStatus: "pending",
        paymentMethod: payment_method,
        deliveryMethod: delivery_method,
        deliveryAddress: delivery_address,
        city: city,
        novaPoshtaWarehouse: novaposhta_warehouse,
        trackingNumber: tracking_number,
      },
    });

    // Create order items
    const orderItems = [];
    for (const item of products) {
      const orderItem = await prisma.orderItem.create({
        data: {
          orderId: order.id,
          productId: item.product.id,
          quantity: item.quantity,
          unitPrice: item.price || 0,
          lineTotal: (item.price || 0) * item.quantity,
          // Editor project integration
          projectId: item.projectId || null,
          previewImage: item.previewImage || null,
          finalFileUrl: item.finalFileUrl || null,
          configuration: item.configuration || null,
        },
        include: {
          product: true,
        },
      });
      orderItems.push(orderItem);
    }

    // Prepare email data
    const emailData: OrderEmailData = {
      orderId: order.id,
      orderNumber: `${order.id}`,
      customerName: order.customerName,
      customerEmail: order.customerEmail,
      customerPhone: order.customerPhone || '',
      items: orderItems.map(item => ({
        name: item.product.name,
        quantity: item.quantity,
        price: Number(item.product.price),
      })),
      subtotal: total,
      shippingCost: 0, // You can calculate shipping cost based on delivery method
      total: total,
      paymentMethod: payment_method || 'cash',
      deliveryMethod: delivery_method || 'pickup',
      deliveryAddress: delivery_address,
      city: city,
      novaPoshtaWarehouse: novaposhta_warehouse,
      trackingNumber: tracking_number,
      createdAt: order.createdAt,
    };

    // Send emails (don't wait for completion to avoid slowing down the response)
    sendOrderEmails(emailData).catch(error => {
      logApiError('API:Orders:Email', error, { orderId: order.id });
    });

    // Audit log
    await logAuditAction({
      userId: user.id,
      action: AUDIT_ACTIONS.ORDER_CREATE,
      resourceType: 'order',
      resourceId: order.id,
      details: {
        total: order.totalPrice,
        itemCount: orderItems.length,
        paymentMethod: payment_method,
        deliveryMethod: delivery_method,
      },
    });

    logger.info('API:Orders', 'Order created successfully', { 
      orderId: order.id, 
      total: order.totalPrice, 
      itemCount: orderItems.length 
    });

    return NextResponse.json({ message: 'Order submitted successfully', order }, { status: 201 });
  } catch (error) {
    logApiError('API:Orders', error, { action: 'create_order' });
    return NextResponse.json(
      { error: 'Failed to create order. Please try again or contact support.' },
      { status: 500 }
    );
  }
}
);