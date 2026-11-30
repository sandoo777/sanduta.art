import { Module } from '@nestjs/common';
import { createPurchaseOrderReceivingGateway } from '../../../src/modules/purchasing/infrastructure/prismaPurchaseOrderReceivingGateway';
import { PurchasingController } from './purchasing.controller';
import { PurchasingService } from './purchasing.service';

@Module({
  controllers: [PurchasingController],
  providers: [
    PurchasingService,
    {
      provide: 'PURCHASE_ORDER_RECEIVING_GATEWAY',
      useValue: createPurchaseOrderReceivingGateway(),
    },
  ],
})
export class PurchasingModule {}
