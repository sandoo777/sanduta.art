"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapProductToConfigurator = mapProductToConfigurator;
const PLACEHOLDER_IMAGE = '/placeholder-product.svg';
function ensureArray(value) {
    if (!value) {
        return [];
    }
    if (Array.isArray(value)) {
        return value;
    }
    return [];
}
function sanitizePricing(product) {
    const basePrice = typeof product.price === 'object' ? Number(product.price) : Number(product.price ?? 0);
    const fallback = {
        type: 'fixed',
        basePrice,
        priceBreaks: [],
    };
    if (!product.pricing) {
        return fallback;
    }
    try {
        const parsedUnknown = typeof product.pricing === 'string'
            ? JSON.parse(product.pricing)
            : product.pricing;
        if (!parsedUnknown || typeof parsedUnknown !== 'object') {
            return fallback;
        }
        const parsed = parsedUnknown;
        const parsedPriceBreaks = ensureArray(parsed.priceBreaks);
        return {
            type: parsed.type ?? fallback.type,
            basePrice: Number(parsed.basePrice ?? fallback.basePrice),
            priceBreaks: parsedPriceBreaks.map((pb) => ({
                minQuantity: Number(pb.minQuantity ?? 1),
                maxQuantity: pb.maxQuantity ?? null,
                pricePerUnit: Number(pb.pricePerUnit ?? fallback.basePrice),
            })),
            formula: parsed.formula,
            discounts: parsed.discounts,
        };
    }
    catch (error) {
        console.warn('Failed to parse pricing payload', error);
        return fallback;
    }
}
function parseJsonField(value) {
    if (!value) {
        return undefined;
    }
    try {
        if (typeof value === 'string') {
            return JSON.parse(value);
        }
        return value;
    }
    catch (error) {
        console.warn('Failed to parse JSON field', error);
        return undefined;
    }
}
function sanitizeOptions(product) {
    const rawOptions = ensureArray(product.options);
    return rawOptions.map((option, index) => ({
        id: option.id ?? `${product.id}-option-${index}`,
        name: option.name,
        type: option.type,
        required: option.required,
        values: option.values.map((value, valueIndex) => ({
            id: `${option.id ?? `${product.id}-option-${index}`}-value-${valueIndex}`,
            ...value,
        })),
        rules: option.rules,
    }));
}
function parseJsonNotes(payload) {
    if (!payload) {
        return undefined;
    }
    const trimmed = payload.trim();
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
        return undefined;
    }
    try {
        return JSON.parse(trimmed);
    }
    catch (error) {
        console.warn('Unable to parse notes payload as JSON', error);
        return undefined;
    }
}
function toNumber(value) {
    if (value == null) {
        return undefined;
    }
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : undefined;
}
function mapProductToConfigurator(product) {
    if (!product.active) {
        throw new Error('Product is inactive');
    }
    const pricing = sanitizePricing(product);
    const options = sanitizeOptions(product);
    const materials = (product.materials ?? [])
        .map((entry) => {
        if (!entry.material) {
            return undefined;
        }
        const constraints = parseJsonNotes(entry.material.notes ?? undefined);
        return {
            id: entry.material.id ?? '',
            name: entry.material.name ?? 'Unnamed material',
            unit: entry.material.unit ?? 'unit',
            costPerUnit: Number(entry.material.salePrice ?? entry.material.purchasePrice ?? 0),
            colorName: entry.material.colorName ?? null,
            colorCode: entry.material.colorCode ?? null,
            thumbnailUrl: entry.material.thumbnailUrl ?? null,
            thumbnailImage: entry.material.thumbnailUrl ?? null,
            macroTextureUrl: entry.material.macroTextureUrl ?? null,
            macroTextureImage: entry.material.macroTextureUrl ?? null,
            priceModifier: toNumber(entry.priceModifier ?? undefined),
            notes: entry.material.notes ?? null,
            constraints: constraints
                ? {
                    maxWidth: constraints.maxWidth,
                    maxHeight: constraints.maxHeight,
                    minWidth: constraints.minWidth,
                    minHeight: constraints.minHeight,
                    unit: constraints.unit,
                }
                : undefined,
        };
    })
        .filter((material) => material !== undefined && Boolean(material.id));
    const printMethods = (product.printMethods ?? [])
        .map((entry) => {
        if (!entry.printMethod) {
            return undefined;
        }
        return {
            id: entry.printMethod.id ?? '',
            name: entry.printMethod.name ?? 'Unnamed print method',
            type: entry.printMethod.type ?? 'standard',
            costPerM2: entry.printMethod.costPerM2 ? Number(entry.printMethod.costPerM2) : null,
            costPerSheet: entry.printMethod.costPerSheet ? Number(entry.printMethod.costPerSheet) : null,
            maxWidth: entry.printMethod.maxWidth ?? null,
            maxHeight: entry.printMethod.maxHeight ?? null,
            materialIds: entry.printMethod.materialIds ?? [],
        };
    })
        .filter((method) => method !== undefined && Boolean(method.id));
    const finishing = (product.finishing ?? [])
        .map((entry) => {
        if (!entry.finishing) {
            return undefined;
        }
        return {
            id: entry.finishing.id ?? '',
            name: entry.finishing.name ?? 'Unnamed finishing',
            costFix: entry.finishing.costFix ? Number(entry.finishing.costFix) : null,
            costPerUnit: entry.finishing.costPerUnit ? Number(entry.finishing.costPerUnit) : null,
            costPerM2: entry.finishing.costPerM2 ? Number(entry.finishing.costPerM2) : null,
            priceModifier: toNumber(entry.priceModifier ?? undefined) ?? 0,
            compatibleMaterialIds: entry.finishing.compatibleMaterialIds ?? [],
            compatiblePrintMethodIds: entry.finishing.compatiblePrintMethodIds ?? [],
        };
    })
        .filter((item) => item !== undefined && Boolean(item.id));
    const production = parseJsonField(product.production);
    const dimensions = parseJsonField(product.dimensions);
    const seo = product.metaTitle || product.metaDescription || product.ogImage
        ? {
            metaTitle: product.metaTitle ?? undefined,
            metaDescription: product.metaDescription ?? undefined,
            ogImage: product.ogImage ?? undefined,
        }
        : undefined;
    const images = (product.images ?? [])
        .map((image) => image.url ?? '')
        .filter((image) => Boolean(image));
    const defaultImage = images[0] ?? PLACEHOLDER_IMAGE;
    const defaults = {
        materialId: materials[0]?.id,
        printMethodId: printMethods[0]?.id,
        finishingIds: finishing.map((item) => item.id).filter((id) => Boolean(id)),
        optionValues: options.reduce((acc, option) => {
            if (option.type === 'checkbox') {
                acc[option.id] = [];
            }
            else if (option.values.length > 0) {
                acc[option.id] = option.values[0].value;
            }
            return acc;
        }, {}),
        quantity: 1,
    };
    return {
        id: product.id,
        slug: product.slug,
        name: product.name,
        description: product.description,
        descriptionShort: product.descriptionShort,
        type: (product.type ?? 'STANDARD'),
        active: product.active,
        options,
        materials,
        printMethods,
        finishing,
        pricing,
        production,
        dimensions,
        seo,
        images,
        defaultImage,
        defaults,
    };
}
