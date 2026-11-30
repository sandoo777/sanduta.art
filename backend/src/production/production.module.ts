import { Module } from '@nestjs/common';
import { createProductionJobLifecycleGateway } from '../../../src/modules/production/infrastructure/prismaProductionJobLifecycleGateway';
import { ProductionController } from './production.controller';
import { ProductionService } from './production.service';

@Module({
  controllers: [ProductionController],
  providers: [
    ProductionService,
    {
      provide: 'PRODUCTION_LIFECYCLE_GATEWAY',
      useValue: createProductionJobLifecycleGateway(),
    },
  ],
})
export class ProductionModule {}
