import { Inject, Injectable } from '@nestjs/common';
import {
  transitionProductionJobStatus,
  type ProductionJobLifecycleGateway,
  type TransitionProductionJobStatusInput,
} from '../../../src/modules/production/application/transitionProductionJobStatus';

@Injectable()
export class ProductionService {
  constructor(
    @Inject('PRODUCTION_LIFECYCLE_GATEWAY')
    private readonly gateway: ProductionJobLifecycleGateway,
  ) {}

  async transitionStatus(input: TransitionProductionJobStatusInput) {
    return transitionProductionJobStatus(input, this.gateway);
  }
}
