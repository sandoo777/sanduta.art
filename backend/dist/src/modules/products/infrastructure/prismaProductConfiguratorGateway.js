"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.prismaProductConfiguratorGateway = void 0;
const prisma_1 = require("../../../lib/prisma");
exports.prismaProductConfiguratorGateway = {
    async findProductForConfigurator(identifier) {
        return prisma_1.prisma.product.findFirst({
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
        });
    },
};
