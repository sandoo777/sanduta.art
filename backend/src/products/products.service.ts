import { Inject, Injectable } from '@nestjs/common';
import {
  getProductConfigurator,
  type ProductConfiguratorGateway,
} from '../../../src/modules/products/application/getProductConfigurator';

@Injectable()
export class ProductsService {
  constructor(
    @Inject('PRODUCT_CONFIGURATOR_GATEWAY')
    private readonly gateway: ProductConfiguratorGateway,
  ) {}

  async getConfigurator(identifier: string) {
    return getProductConfigurator({ identifier }, this.gateway);
  }
}
