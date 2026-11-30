import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module';
import { MaterialsModule } from './materials/materials.module';
import { OrdersModule } from './orders/orders.module';
import { ProductionModule } from './production/production.module';
import { ProductsModule } from './products/products.module';
import { PurchasingModule } from './purchasing/purchasing.module';

@Module({
  imports: [HealthModule, ProductsModule, ProductionModule, PurchasingModule, MaterialsModule, OrdersModule],
})
export class AppModule {}
