import { Controller, Get, HttpException, Param } from '@nestjs/common';
import { ProductsService } from './products.service';

@Controller('dev')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  private createErrorPayload(message: string) {
    return {
      error: message,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('products/:id/configurator')
  async getProductConfigurator(@Param('id') id: string) {
    if (process.env.NODE_ENV === 'production') {
      throw new HttpException(this.createErrorPayload('This pilot endpoint is disabled in production.'), 403);
    }

    const result = await this.productsService.getConfigurator(id);

    if (!result.ok) {
      throw new HttpException(this.createErrorPayload(result.error), result.status);
    }

    return result.item;
  }
}
