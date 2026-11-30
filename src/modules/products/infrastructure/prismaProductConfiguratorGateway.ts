import { prisma } from '../../../lib/prisma';
import type {
  ProductConfiguratorGateway,
  ProductConfiguratorRecord,
} from '../application/getProductConfigurator';

export const prismaProductConfiguratorGateway: ProductConfiguratorGateway = {
  async findProductForConfigurator(identifier: string): Promise<ProductConfiguratorRecord | null> {
    return prisma.product.findFirst({
      where: {
        active: true,
        OR: [{ id: identifier }, { slug: identifier }],
      },
      include: {
        images: true,
        materials: {
          include: {
            material: true,
          },
        },
        printMethods: {
          include: {
            printMethod: true,
          },
        },
        finishing: {
          include: {
            finishing: true,
          },
        },
      },
    }) as Promise<ProductConfiguratorRecord | null>;
  },
};
