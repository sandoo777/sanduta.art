export type OfflineOrderChannel = 'WALK_IN' | 'PHONE' | 'EMAIL';

export interface OfflineOrderLineInput {
  productId: string;
  variantId?: string;
  quantity: number;
  dimensions?: string;
  material?: string;
  notes?: string;
}

export interface OfflineQuickCreatePayload {
  customerId: string;
  channel: OfflineOrderChannel;
  items: OfflineOrderLineInput[];
  dueDate?: string;
  productionNotes?: string;
  assignedToUserId?: string;
}

const CHANNEL_SET = new Set<OfflineOrderChannel>(['WALK_IN', 'PHONE', 'EMAIL']);

export function normalizeOfflineChannel(value: unknown): OfflineOrderChannel | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim().toUpperCase().replace('-', '_');
  if (CHANNEL_SET.has(normalized as OfflineOrderChannel)) {
    return normalized as OfflineOrderChannel;
  }

  return null;
}

export function validateOfflineOrderLine(item: OfflineOrderLineInput, index: number): string | null {
  if (!item.productId || typeof item.productId !== 'string') {
    return `Line ${index + 1}: product is required.`;
  }

  if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
    return `Line ${index + 1}: quantity must be greater than 0.`;
  }

  return null;
}

export function validateOfflineQuickCreatePayload(payload: OfflineQuickCreatePayload): string[] {
  const errors: string[] = [];

  if (!payload.customerId || typeof payload.customerId !== 'string') {
    errors.push('Customer is required.');
  }

  if (!CHANNEL_SET.has(payload.channel)) {
    errors.push('Channel must be one of WALK_IN, PHONE or EMAIL.');
  }

  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    errors.push('At least one order line is required.');
  } else {
    payload.items.forEach((item, index) => {
      const lineError = validateOfflineOrderLine(item, index);
      if (lineError) {
        errors.push(lineError);
      }
    });
  }

  return errors;
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateLineTotal(unitPrice: number, quantity: number): number {
  return roundMoney(unitPrice * quantity);
}

export function buildOfflineOrderLineDescription(item: OfflineOrderLineInput): string | undefined {
  const parts: string[] = [];

  if (item.dimensions?.trim()) {
    parts.push(`Dimensiuni: ${item.dimensions.trim()}`);
  }

  if (item.material?.trim()) {
    parts.push(`Material: ${item.material.trim()}`);
  }

  if (item.notes?.trim()) {
    parts.push(`Obs: ${item.notes.trim()}`);
  }

  if (parts.length === 0) {
    return undefined;
  }

  return parts.join(' | ');
}
