"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProductsController = void 0;
const common_1 = require("@nestjs/common");
const products_service_1 = require("./products.service");
let ProductsController = class ProductsController {
    productsService;
    constructor(productsService) {
        this.productsService = productsService;
    }
    createErrorPayload(message) {
        return {
            error: message,
            timestamp: new Date().toISOString(),
        };
    }
    async getProductConfigurator(id) {
        if (process.env.NODE_ENV === 'production') {
            throw new common_1.HttpException(this.createErrorPayload('This pilot endpoint is disabled in production.'), 403);
        }
        const result = await this.productsService.getConfigurator(id);
        if (!result.ok) {
            throw new common_1.HttpException(this.createErrorPayload(result.error), result.status);
        }
        return result.item;
    }
};
exports.ProductsController = ProductsController;
__decorate([
    (0, common_1.Get)('products/:id/configurator'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], ProductsController.prototype, "getProductConfigurator", null);
exports.ProductsController = ProductsController = __decorate([
    (0, common_1.Controller)('dev'),
    __metadata("design:paramtypes", [products_service_1.ProductsService])
], ProductsController);
