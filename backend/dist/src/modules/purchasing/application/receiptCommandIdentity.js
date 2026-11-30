"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeReceiptLines = normalizeReceiptLines;
exports.computeReceiptPayloadHash = computeReceiptPayloadHash;
exports.buildReceiptCommandIdentity = buildReceiptCommandIdentity;
const node_crypto_1 = __importDefault(require("node:crypto"));
function stableStringify(value) {
    if (value === null || typeof value !== 'object') {
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
        return `[${value.map((item) => stableStringify(item)).join(',')}]`;
    }
    const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
}
function normalizeReceiptLines(lines) {
    const normalized = lines
        .map((line) => ({
        materialId: String(line?.materialId ?? '').trim(),
        quantity: Number(line?.quantity ?? 0),
        unit: String(line?.unit ?? 'unit').trim() || 'unit',
    }))
        .filter((line) => line.materialId.length > 0 && Number.isFinite(line.quantity) && line.quantity > 0)
        .sort((a, b) => {
        const materialCmp = a.materialId.localeCompare(b.materialId);
        if (materialCmp !== 0) {
            return materialCmp;
        }
        if (a.quantity !== b.quantity) {
            return a.quantity - b.quantity;
        }
        return a.unit.localeCompare(b.unit);
    });
    return normalized;
}
function computeReceiptPayloadHash(lines) {
    const canonical = stableStringify({
        receivedQuantities: lines.map((line) => ({
            materialId: line.materialId,
            quantity: Number(line.quantity),
            unit: line.unit,
        })),
    });
    return node_crypto_1.default.createHash('sha256').update(canonical).digest('hex');
}
function buildReceiptCommandIdentity(input) {
    const resourceId = String(input.purchaseOrderId ?? '').trim();
    const actorUserId = String(input.actorUserId ?? '').trim();
    const payloadHash = computeReceiptPayloadHash(input.lines);
    const commandId = input.commandId && input.commandId.trim().length > 0
        ? input.commandId.trim()
        : node_crypto_1.default
            .createHash('sha256')
            .update(`purchase-receiving|POST|${resourceId}|${actorUserId}|${payloadHash}`)
            .digest('hex');
    return {
        commandId,
        scope: 'purchase-receiving',
        audience: 'sanduta-art-backend',
        method: 'POST',
        resourceId,
        payloadHash,
    };
}
