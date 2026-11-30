import { NextRequest, NextResponse } from 'next/server';
import { logger, logApiError, createErrorResponse } from '@/lib/logger';
import { getProductConfigurator } from '@/modules/products/application/getProductConfigurator';
import { isProductConfiguratorBackendDelegationEnabled, fetchProductConfiguratorFromBackend } from '@/modules/products/infrastructure/productConfiguratorBackendClient';
import { prismaProductConfiguratorGateway } from '@/modules/products/infrastructure/prismaProductConfiguratorGateway';

const TAG = 'API:Products:Configurator';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  let productId: string | undefined;

  try {
    const { id: identifier } = await params;
    productId = identifier;

    if (isProductConfiguratorBackendDelegationEnabled()) {
      const backendResult = await fetchProductConfiguratorFromBackend(identifier);

      if (!backendResult.ok) {
        logger.warn(TAG, 'Product configurator backend delegation failed', {
          productId: identifier,
          status: backendResult.status,
          error: backendResult.error,
        });

        return createErrorResponse(backendResult.error, backendResult.status || 503);
      }

      logger.info(TAG, 'Configurator payload delegated to NestJS backend', {
        productId: backendResult.item.id,
      });

      const response = NextResponse.json(backendResult.item);
      response.headers.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=900');
      return response;
    }

    const result = await getProductConfigurator(
      { identifier },
      prismaProductConfiguratorGateway,
    );

    if (!result.ok) {
      return createErrorResponse(result.error, result.status);
    }

    logger.info(TAG, 'Configurator payload ready', { productId: result.item.id });

    const response = NextResponse.json(result.item);
    response.headers.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=900');
    return response;
  } catch (error) {
    logApiError(TAG, error, { productId });
    return createErrorResponse(
      'Nu am reușit să încărcăm datele necesare pentru configurator',
      500
    );
  }
}
