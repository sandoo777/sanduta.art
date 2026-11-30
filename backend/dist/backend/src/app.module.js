"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
require("reflect-metadata");
const common_1 = require("@nestjs/common");
const health_module_1 = require("./health/health.module");
const materials_module_1 = require("./materials/materials.module");
const orders_module_1 = require("./orders/orders.module");
const production_module_1 = require("./production/production.module");
const products_module_1 = require("./products/products.module");
const purchasing_module_1 = require("./purchasing/purchasing.module");
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [health_module_1.HealthModule, products_module_1.ProductsModule, production_module_1.ProductionModule, purchasing_module_1.PurchasingModule, materials_module_1.MaterialsModule, orders_module_1.OrdersModule],
    })
], AppModule);
