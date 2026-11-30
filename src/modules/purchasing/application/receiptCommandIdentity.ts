import crypto from 'node:crypto';

export type ReceiptCommandLine = {
  materialId: string;
  quantity: number;
  unit: string;
};

export type ReceiptCommandIdentity = {
  commandId: string;
  scope: 'purchase-receiving';
  audience: 'sanduta-art-backend';
  method: 'POST';
  resourceId: string;
  payloadHash: string;
};

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
}

export function normalizeReceiptLines(lines: Array<{ materialId?: string; quantity?: unknown; unit?: unknown }>): ReceiptCommandLine[] {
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

export function computeReceiptPayloadHash(lines: ReceiptCommandLine[]): string {
  const canonical = stableStringify({
    receivedQuantities: lines.map((line) => ({
      materialId: line.materialId,
      quantity: Number(line.quantity),
      unit: line.unit,
    })),
  });

  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function buildReceiptCommandIdentity(input: {
  purchaseOrderId: string;
  actorUserId: string;
  lines: ReceiptCommandLine[];
  commandId?: string;
}): ReceiptCommandIdentity {
  const resourceId = String(input.purchaseOrderId ?? '').trim();
  const actorUserId = String(input.actorUserId ?? '').trim();
  const payloadHash = computeReceiptPayloadHash(input.lines);

  const commandId =
    input.commandId && input.commandId.trim().length > 0
      ? input.commandId.trim()
      : crypto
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
