"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getProductConfigurator = getProductConfigurator;
const mapProductToConfigurator_1 = require("../../../lib/products/mapProductToConfigurator");
function createFailure(status, error) {
    return { ok: false, status, error };
}
async function getProductConfigurator(input, gateway) {
    const identifier = String(input.identifier ?? '').trim();
    if (!identifier) {
        return createFailure(400, 'ID-ul produsului este obligatoriu');
    }
    const product = await gateway.findProductForConfigurator(identifier);
    if (!product || !product.active) {
        return createFailure(404, 'Produsul nu a fost găsit sau nu este activ');
    }
    if (!product.pricing) {
        return createFailure(422, 'Produsul nu are configurarea de preț necesară pentru configurator');
    }
    try {
        return {
            ok: true,
            item: (0, mapProductToConfigurator_1.mapProductToConfigurator)(product),
        };
    }
    catch (error) {
        if (error instanceof Error && /inactive/i.test(error.message)) {
            return createFailure(404, 'Produsul nu a fost găsit sau nu este activ');
        }
        return createFailure(500, 'Nu am reușit să încărcăm datele necesare pentru configurator');
    }
}
