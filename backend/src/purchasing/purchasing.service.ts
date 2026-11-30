import { Inject, Injectable } from '@nestjs/common';
import {
  receivePurchaseOrder,
  type PurchaseOrderReceiptGateway,
  type PurchaseOrderReceiptInput,
} from '../../../src/modules/purchasing/application/receivePurchaseOrder';

@Injectable()
export class PurchasingService {
  constructor(
    @Inject('PURCHASE_ORDER_RECEIVING_GATEWAY')
    private readonly gateway: PurchaseOrderReceiptGateway,
  ) {}

  async receivePurchaseOrder(input: PurchaseOrderReceiptInput) {
    return receivePurchaseOrder(input, this.gateway);
  }
}
