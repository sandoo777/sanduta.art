import { Module } from '@nestjs/common';
import { prismaProductConfiguratorGateway } from '../../../src/modules/products/infrastructure/prismaProductConfiguratorGateway';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  controllers: [ProductsController],
  providers: [
    ProductsService,
    {
      provide: 'PRODUCT_CONFIGURATOR_GATEWAY',
      useValue: prismaProductConfiguratorGateway,
    },
  ],
})
export class ProductsModule {}
