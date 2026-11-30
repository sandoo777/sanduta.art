import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth-helpers';
import { sendOrderConfirmationEmail, sendAdminNewOrderEmail, type OrderEmailData } from '@/lib/email';
import { logger, logApiError, createErrorResponse } from '@/lib/logger';

export async function POST() {
  try {
    const { user, error } = await requireRole(['ADMIN']);
    if (error) return error;

    logger.info('API:EmailTest', 'Testing email sending', { userId: user.id });

    // Test data
    const testOrder: OrderEmailData = {
      orderId: 'TEST-' + Date.now(),
      orderNumber: 'ORD-TEST-001',
      customerName: 'Test Customer',
      customerEmail: user.email || 'admin@sanduta.art', // Send to admin's email for testing
      customerPhone: '+37300000000',
      total: 199.99,
      items: [
        {
          name: 'Canvas Print A4',
          quantity: 2,
          price: 99.99
        }
      ],
      subtotal: 199.99,
      shippingCost: 0,
      paymentMethod: 'card',
      deliveryMethod: 'courier',
      createdAt: new Date()
    };

    type EmailResult = Awaited<ReturnType<typeof sendOrderConfirmationEmail>>;

    const results: {
      customerEmail: EmailResult | null;
      adminEmail: EmailResult | null;
      errors: string[];
    } = {
      customerEmail: null,
      adminEmail: null,
      errors: []
    };

    // Test 1: Customer confirmation email
    try {
      logger.info('API:EmailTest', 'Sending customer confirmation email');
      results.customerEmail = await sendOrderConfirmationEmail(testOrder);
      logger.info('API:EmailTest', 'Customer email result', {
        success: results.customerEmail.success,
      });
    } catch (err) {
      const errorMsg = `Customer email failed: ${err instanceof Error ? err.message : 'Unknown error'}`;
      logger.error('API:EmailTest', errorMsg, { error: err });
      results.errors.push(errorMsg);
    }

    // Test 2: Admin notification email
    try {
      logger.info('API:EmailTest', 'Sending admin notification email');
      results.adminEmail = await sendAdminNewOrderEmail(testOrder);
      logger.info('API:EmailTest', 'Admin email result', {
        success: results.adminEmail.success,
      });
    } catch (err) {
      const errorMsg = `Admin email failed: ${err instanceof Error ? err.message : 'Unknown error'}`;
      logger.error('API:EmailTest', errorMsg, { error: err });
      results.errors.push(errorMsg);
    }

    // Determine overall status
    const customerSuccess = results.customerEmail?.success === true;
    const adminSuccess = results.adminEmail?.success === true;
    const allSuccess = customerSuccess && adminSuccess && results.errors.length === 0;
    const partialSuccess = (customerSuccess || adminSuccess) && !allSuccess;
    const status = allSuccess ? 'success' : partialSuccess ? 'partial' : 'failed';

    return NextResponse.json({
      status,
      message: allSuccess 
        ? 'Toate email-urile au fost trimise cu succes'
        : partialSuccess
        ? 'Unele email-uri au fost trimise, altele au eșuat'
        : 'Trimiterea email-urilor a eșuat',
      testOrder: {
        orderId: testOrder.orderId,
        orderNumber: testOrder.orderNumber,
        recipient: testOrder.customerEmail
      },
      results: {
        customerEmail: results.customerEmail ? {
          success: results.customerEmail.success,
          error: results.customerEmail.success
            ? null
            : String((results.customerEmail.error as { message?: unknown } | undefined)?.message ?? 'Unknown error'),
        } : null,
        adminEmail: results.adminEmail ? {
          success: results.adminEmail.success,
          error: results.adminEmail.success
            ? null
            : String((results.adminEmail.error as { message?: unknown } | undefined)?.message ?? 'Unknown error'),
        } : null,
        errors: results.errors
      },
      resendDashboard: 'https://resend.com/emails',
      instructions: [
        '1. Verifică inbox-ul la ' + testOrder.customerEmail,
        '2. Verifică folder-ul Spam/Junk',
        '3. Accesează Resend Dashboard pentru statistici detaliate',
        '4. Verifică delivery rate și bounce rate în dashboard'
      ]
    }, { status: allSuccess ? 200 : partialSuccess ? 207 : 500 });

  } catch (error) {
    logApiError('API:EmailTest', error);
    return createErrorResponse('Failed to test email sending', 500);
  }
}
