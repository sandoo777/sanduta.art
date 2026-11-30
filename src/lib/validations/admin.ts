import { z } from 'zod';
import { UserRole } from '@prisma/client';
import { normalizeEquipmentType, type EquipmentType } from '@/modules/machines/types';

// ==================== Product Schema ====================
export const productFormSchema = z.object({
  name: z.string()
    .min(1, 'Product name is required')
    .min(3, 'Product name must be at least 3 characters')
    .max(100, 'Product name must be less than 100 characters'),
  
  category: z.string()
    .min(1, 'Category is required'),
  
  price: z.string()
    .min(1, 'Price is required')
    .refine((val) => !isNaN(Number(val)) && Number(val) > 0, {
      message: 'Price must be a positive number',
    }),
  
  image_url: z.string().url('Invalid image URL').optional().or(z.literal('')),
  
  options: z.string()
    .optional()
    .refine((val) => {
      if (!val || val.trim() === '') return true;
      try {
        JSON.parse(val);
        return true;
      } catch {
        return false;
      }
    }, {
      message: 'Options must be valid JSON',
    }),
});

export type ProductFormData = z.infer<typeof productFormSchema>;

// ==================== Category Schema ====================
export const categoryFormSchema = z.object({
  name: z.string()
    .min(1, 'Category name is required')
    .min(2, 'Category name must be at least 2 characters')
    .max(50, 'Category name must be less than 50 characters'),
  
  slug: z.string()
    .min(1, 'Slug is required')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase and contain only letters, numbers, and hyphens')
    .refine((val) => !val.includes(' '), {
      message: 'Slug cannot contain spaces',
    }),
  
  parentId: z.string()
    .nullable()
    .optional()
    .refine((val) => val === null || val === undefined || val.length > 0, {
      message: 'Parent ID must be a valid string or null',
    }),
  
  color: z.string()
    .regex(/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/, 'Invalid color format (must be hex color)')
    .default('#3B82F6'),
  
  icon: z.string()
    .min(1, 'Icon is required')
    .default('📦'),
});

export type CategoryFormData = z.infer<typeof categoryFormSchema>;

// ==================== User Schema ====================
export const userFormSchema = z.object({
  name: z.string()
    .min(1, 'Name is required')
    .min(2, 'Name must be at least 2 characters')
    .max(100, 'Name must be less than 100 characters'),
  
  email: z.string()
    .min(1, 'Email is required')
    .email('Invalid email format'),
  
  password: z.string()
    .optional()
    .refine((val) => {
      // Password required only for new users (will be validated at component level)
      // For existing users, password is optional
      if (!val || val === '') return true;
      return val.length >= 6;
    }, {
      message: 'Password must be at least 6 characters',
    }),
  
  role: z.nativeEnum(UserRole, {
    message: 'Invalid user role',
  }),
  
  active: z.boolean().default(true),
});

export type UserFormData = z.infer<typeof userFormSchema>;

// ==================== Customer Schema ====================
export const customerFormSchema = z.object({
  name: z.string()
    .min(1, 'Name is required')
    .min(2, 'Name must be at least 2 characters')
    .max(100, 'Name must be less than 100 characters'),
  
  email: z.string()
    .email('Invalid email format')
    .optional()
    .or(z.literal('')),
  
  phone: z.string()
    .optional()
    .or(z.literal('')),
  
  company: z.string()
    .optional()
    .or(z.literal('')),
  
  address: z.string()
    .optional()
    .or(z.literal('')),
  
  city: z.string()
    .optional()
    .or(z.literal('')),
  
  country: z.string()
    .optional()
    .or(z.literal('')),
});

export type CustomerFormData = z.infer<typeof customerFormSchema>;

// ==================== Material Schema ====================
export const DEFAULT_MINIMUM_MARGIN_PERCENT = 15;

const optionalMaterialNumber = (message: string) => z.string()
  .optional()
  .or(z.literal(''))
  .refine((val) => val === '' || (!isNaN(Number(val)) && Number(val) >= 0), {
    message,
  });

const materialPriceBreakRowSchema = z.object({
  qtyMin: z.string().min(1, 'Cantitatea minimă este obligatorie').refine((val) => Number.isFinite(Number(val)) && Number(val) >= 0, {
    message: 'Cantitatea minimă trebuie să fie un număr valid',
  }),
  qtyMax: z.string().optional().or(z.literal('')).refine((val) => val === '' || (Number.isFinite(Number(val)) && Number(val) >= 0), {
    message: 'Cantitatea maximă trebuie să fie un număr valid',
  }),
  price: z.string().min(1, 'Prețul este obligatoriu').refine((val) => Number.isFinite(Number(val)) && Number(val) >= 0, {
    message: 'Prețul trebuie să fie un număr valid',
  }),
  discount: z.string().optional().or(z.literal('')).refine((val) => val === '' || (Number.isFinite(Number(val)) && Number(val) >= 0 && Number(val) <= 100), {
    message: 'Reducerea trebuie să fie între 0 și 100',
  }),
}).superRefine((row, ctx) => {
  const qtyMin = Number(row.qtyMin);
  const qtyMaxValue = row.qtyMax === '' ? null : Number(row.qtyMax);

  if (Number.isFinite(qtyMin) && qtyMaxValue !== null && Number.isFinite(qtyMaxValue) && qtyMaxValue < qtyMin) {
    ctx.addIssue({
      code: 'custom',
      message: 'Cantitatea maximă trebuie să fie mai mare sau egală cu minimul',
      path: ['qtyMax'],
    });
  }
});

function validateMaterialPriceBreakRanges(rows: MaterialFormData['priceBreaks'], ctx: z.RefinementCtx) {
  if (!rows || rows.length === 0) {
    return;
  }

  const sortedRows = rows
    .map((row, index) => ({
      index,
      qtyMin: Number(row.qtyMin),
      qtyMax: row.qtyMax === '' || row.qtyMax === undefined ? null : Number(row.qtyMax),
      originalRow: row,
    }))
    .filter((row) => Number.isFinite(row.qtyMin))
    .sort((a, b) => a.qtyMin - b.qtyMin);

  if (sortedRows.length === 0) {
    return;
  }

  sortedRows.forEach((row, sortedIndex) => {
    const isOpenEnded = row.qtyMax === null;
    const isLastInSortedSequence = sortedIndex === sortedRows.length - 1;
    const nextRow = sortedRows[sortedIndex + 1];

    if (isOpenEnded && !isLastInSortedSequence) {
      ctx.addIssue({
        code: 'custom',
        message: 'Ultimul rând deschis trebuie să fie ultimul din listă',
        path: ['priceBreaks', row.index, 'qtyMax'],
      });
    }

    if (!nextRow) {
      return;
    }

    if (row.qtyMax !== null && nextRow.qtyMin <= row.qtyMax) {
      ctx.addIssue({
        code: 'custom',
        message: 'Intervalele de preț se suprapun; ajustați limitele',
        path: ['priceBreaks', nextRow.index, 'qtyMin'],
      });
    }

    if (row.qtyMax !== null && nextRow.qtyMin > row.qtyMax + 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'Există un gol între intervale; aliniați cantitățile consecutive',
        path: ['priceBreaks', nextRow.index, 'qtyMin'],
      });
    }
  });
}

export const materialFormSchema = z.object({
  name: z.string()
    .min(1, 'Material name is required')
    .min(2, 'Material name must be at least 2 characters')
    .max(100, 'Material name must be less than 100 characters'),

  categoryId: z.string().min(1, 'Category is required'),
  colorName: z.string().max(100, 'Color name must be less than 100 characters').optional().or(z.literal('')),
  colorCode: z.string().max(100, 'Color code must be less than 100 characters').optional().or(z.literal('')),
  thumbnailImage: z
    .string()
    .optional()
    .or(z.literal(''))
    .refine((value) => {
      if (!value) return true;
      return /^https?:\/\//i.test(value) || value.startsWith('/uploads/');
    }, 'Thumbnail URL invalid'),
  macroTextureImage: z
    .string()
    .optional()
    .or(z.literal(''))
    .refine((value) => {
      if (!value) return true;
      return /^https?:\/\//i.test(value) || value.startsWith('/uploads/');
    }, 'Macro texture URL invalid'),

  consumptionType: z.enum(['AREA_BASED', 'DIRECT']).default('AREA_BASED'),

  active: z.boolean().default(true),

  sku: z.string().max(100, 'SKU must be less than 100 characters').optional().or(z.literal('')),

  unit: z.enum(['liter', 'ml', 'gram', 'kg', 'unit', 'm2', 'meter', 'pcs', 'sheet']),

  packagingLabel: z.string().max(50).optional().or(z.literal('')),
  packagingQty: z.string().optional().or(z.literal('')),
  packagingPrice: z.string().optional().or(z.literal('')),

  finishType: z.string().max(50).optional().or(z.literal('')),
  texture: z.string().max(50, 'Texture must be less than 50 characters').optional().or(z.literal('')),
  stock: z.string()
    .refine((val) => !isNaN(Number(val)) && Number(val) >= 0, {
      message: 'Stock must be a non-negative number',
    }),

  minStock: z.string()
    .refine((val) => !isNaN(Number(val)) && Number(val) >= 0, {
      message: 'Minimum stock must be a non-negative number',
    }),

  purchasePrice: optionalMaterialNumber('Prețul de achiziție trebuie să fie un număr pozitiv'),
  salePrice: optionalMaterialNumber('Prețul de vânzare trebuie să fie un număr pozitiv'),
  salePriceMode: z.enum(['amount', 'percent']).default('amount'),
  salePricePercent: optionalMaterialNumber('Procentul de adaos trebuie să fie un număr pozitiv'),
  minimumMarginPercent: z.string().optional().or(z.literal('')).refine((val) => val === '' || (!isNaN(Number(val)) && Number(val) >= 0 && Number(val) <= 100), {
    message: 'Marginea minimă trebuie să fie între 0% și 100%',
  }),
  thickness: optionalMaterialNumber('Thickness must be a non-negative number'),
  density: optionalMaterialNumber('Density must be a non-negative number'),
  pricePerSqm: z.string().optional().or(z.literal('')),
  pricePerMeter: z.string().optional().or(z.literal('')),
  pricePerUnit: z.string().optional().or(z.literal('')),
  wastePercent: optionalMaterialNumber('Waste percent must be between 0 and 100'),
  formatId: z.string().optional().or(z.literal('')),
  formatName: z.string().optional().or(z.literal('')),
  width_mm: z.string().optional().or(z.literal('')),
  height_mm: z.string().optional().or(z.literal('')),

  notes: z.string().optional().or(z.literal('')),
  compatibleMethods: z.array(z.string()).default([]),
  compatibleEquipment: z.array(z.string()).default([]),
  priceBreaks: z.array(materialPriceBreakRowSchema).default([]).superRefine((rows, ctx) => {
    validateMaterialPriceBreakRanges(rows, ctx);
  }),
}).superRefine((data, ctx) => {
  const hasPurchasePrice = data.purchasePrice !== undefined && data.purchasePrice !== '';
  if (data.salePriceMode === 'percent') {
    if (!hasPurchasePrice) {
      ctx.addIssue({
        code: 'custom',
        message: 'Prețul de achiziție este obligatoriu pentru modul procent',
        path: ['purchasePrice'],
      });
    }

    if (data.salePricePercent === undefined || data.salePricePercent === '') {
      ctx.addIssue({
        code: 'custom',
        message: 'Procentul de adaos este obligatoriu pentru modul procent',
        path: ['salePricePercent'],
      });
    }
  }

  const numericPurchasePrice = hasPurchasePrice && data.purchasePrice !== undefined && data.purchasePrice !== ''
    ? Number(data.purchasePrice)
    : null;
  const minimumMarginValue = data.minimumMarginPercent === undefined || data.minimumMarginPercent === ''
    ? DEFAULT_MINIMUM_MARGIN_PERCENT
    : Number(data.minimumMarginPercent);

  if (numericPurchasePrice !== null && Number.isFinite(numericPurchasePrice) && Number.isFinite(minimumMarginValue) && minimumMarginValue >= 0 && minimumMarginValue <= 100) {
    const minimumAllowedPrice = numericPurchasePrice * (1 + minimumMarginValue / 100);

    data.priceBreaks.forEach((row, index) => {
      const rowPrice = Number(row.price);
      if (Number.isFinite(rowPrice) && rowPrice < minimumAllowedPrice) {
        ctx.addIssue({
          code: 'custom',
          message: `Prețul rândului trebuie să fie cel puțin ${minimumAllowedPrice.toFixed(2)} MDL (margine minimă ${minimumMarginValue}%)`,
          path: ['priceBreaks', index, 'price'],
        });
      }
    });
  }

  if (data.wastePercent !== undefined && data.wastePercent !== '') {
    const wastePercent = Number(data.wastePercent);

    if (wastePercent < 0 || wastePercent > 100) {
      ctx.addIssue({
        code: 'custom',
        message: 'Waste percent must be between 0 and 100',
        path: ['wastePercent'],
      });
    }
  }

  // Note: Dynamic field validation based on category flags will be handled
  // by the CategoryTreeSelector in MaterialForm
});

export type MaterialPriceBreakFormRow = {
  qtyMin: string;
  qtyMax?: string;
  price: string;
  discount?: string;
};

export type MaterialFormData = {
  name: string;
  categoryId: string;
  colorName?: string;
  colorCode?: string;
  thumbnailImage?: string;
  macroTextureImage?: string;
  consumptionType: 'AREA_BASED' | 'DIRECT';
  active: boolean;
  sku?: string;
  unit: 'liter' | 'ml' | 'gram' | 'kg' | 'unit' | 'm2' | 'meter' | 'pcs' | 'sheet';
  packagingLabel?: string;
  packagingQty?: string;
  packagingPrice?: string;
  finishType?: string;
  texture?: string;
  stock: string;
  minStock: string;
  purchasePrice?: string;
  salePrice?: string;
  salePriceMode: 'amount' | 'percent';
  salePricePercent?: string;
  minimumMarginPercent?: string;
  thickness?: string;
  density?: string;
  pricePerSqm?: string;
  pricePerMeter?: string;
  pricePerUnit?: string;
  wastePercent?: string;
  formatId?: string;
  formatName?: string;
  width_mm?: string;
  height_mm?: string;
  notes?: string;
  compatibleMethods: string[];
  compatibleEquipment: string[];
  priceBreaks: MaterialPriceBreakFormRow[];
};

// ==================== Machine Schema ====================
const optionalDecimal = () => z.number().min(0).optional().nullable();
const optionalInt    = () => z.number().int().min(0).optional().nullable();

const machineEquipmentTypeSchema = z.union([
  z.enum([
    'DIGITAL_COLOR',
    'DIGITAL_MONO',
    'UV',
    'LARGE_FORMAT',
    'DTF',
    'SUBLIMATION',
    'OFFSET',
    'EMBROIDERY',
    'PLOTTER_CUTTING',
  ]),
  z.enum(['DIGITAL', 'HOURLY']),
]).transform((value) => normalizeEquipmentType(value) as EquipmentType);

export const machineFormSchema = z.object({
  name: z.string()
    .min(1, 'Numele echipamentului este obligatoriu')
    .min(2, 'Minim 2 caractere')
    .max(100, 'Maxim 100 caractere'),

  type: z.string().min(1, 'Tipul este obligatoriu'),

  equipmentType: machineEquipmentTypeSchema,
  equipmentTypeCatalogItemId: z.string().trim().min(1).nullable().optional(),

  status: z.enum(['AVAILABLE', 'BUSY', 'MAINTENANCE'], { message: 'Status invalid' }),

  // Comune
  speed: z.string().optional().or(z.literal('')),
  maxWidth:  optionalInt(),
  maxHeight: optionalInt(),

  operatorCostPerHour: optionalDecimal(),
  energyConsumptionKw: optionalDecimal(),

  // Large Format
  costPerHour:      optionalDecimal(), // folosit și la Hourly
  speedM2PerHour:   optionalDecimal(),
  inkPerM2:         optionalDecimal(),
  materialPerM2:    optionalDecimal(),
  headAmortPerM2:   optionalDecimal(),
  printerAmortPerM2: optionalDecimal(),
  maintCostPerM2:   optionalDecimal(),

  // Digital
  costClickColor: optionalDecimal(),
  costClickBW:    optionalDecimal(),
  servicePerClick: optionalDecimal(),
  maxFormat:       z.string().optional().nullable(),
  maxGramWeight:   optionalInt(),
  speedPpm:        optionalInt(),

  printMarginsMm:       optionalDecimal(),
  purchaseCostMdl:      optionalDecimal(),
  expectedLifetimePages: optionalInt(),
  electricityCostPerKwh: optionalDecimal(),
  speedProfiles: z.array(z.object({
    minWeight: z.number().int().min(0),
    maxWeight: z.number().int().min(0),
    speedPpm: z.number().int().min(0),
  })).optional(),
  maintenanceComponents: z.array(z.object({
    name: z.string(),
    cost: z.number().min(0),
    expectedLifetimePages: z.number().int().min(1),
  })).optional(),
  tonerConsumables: z.array(z.object({
    type: z.string(),
    cost: z.number().min(0),
    yieldPages: z.number().int().min(1),
  })).optional(),

  compatibleMaterialIds:    z.array(z.string()).default([]),
  compatiblePrintMethodIds: z.array(z.string()).default([]),

  description:     z.string().optional().or(z.literal('')),
  notes:           z.string().optional().or(z.literal('')),
  maintenanceHistory: z.array(z.object({
    id: z.string().optional(),
    machineId: z.string().optional(),
    date: z.union([z.string(), z.date()]).optional(),
    type: z.string().optional(),
    description: z.string().optional(),
    cost: z.number().min(0).nullable().optional(),
    technician: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    createdAt: z.union([z.string(), z.date()]).optional(),
    updatedAt: z.union([z.string(), z.date()]).optional(),
  })).optional(),
  lastMaintenance: z.string().optional().nullable().or(z.literal('')),
  active:          z.boolean().default(true),
});

export type MachineFormInput = z.input<typeof machineFormSchema>;
export type MachineFormData = z.output<typeof machineFormSchema>;

// ==================== Finishing Schema ====================
export const finishingFormSchema = z.object({
  name: z.string()
    .min(1, 'Finishing name is required')
    .min(2, 'Finishing name must be at least 2 characters')
    .max(100, 'Finishing name must be less than 100 characters'),
  
  type: z.string()
    .min(1, 'Type is required'),
  
  price: z.string()
    .min(1, 'Price is required')
    .refine((val) => !isNaN(Number(val)) && Number(val) >= 0, {
      message: 'Price must be a non-negative number',
    }),
  
  description: z.string().optional().or(z.literal('')),
});

export type FinishingFormData = z.infer<typeof finishingFormSchema>;

// ==================== Print Method Schema ====================
export const printMethodFormSchema = z.object({
  name: z.string()
    .min(1, 'Print method name is required')
    .min(2, 'Print method name must be at least 2 characters')
    .max(100, 'Print method name must be less than 100 characters'),
  
  type: z.string()
    .min(1, 'Type is required'),
  
  pricePerUnit: z.string()
    .min(1, 'Price per unit is required')
    .refine((val) => !isNaN(Number(val)) && Number(val) >= 0, {
      message: 'Price must be a non-negative number',
    }),
  
  description: z.string().optional().or(z.literal('')),
});

export type PrintMethodFormData = z.infer<typeof printMethodFormSchema>;

// ==================== Job Schema ====================
export const jobFormSchema = z.object({
  name: z.string()
    .min(1, 'Numele jobului este obligatoriu')
    .min(3, 'Numele trebuie să aibă cel puțin 3 caractere')
    .max(200, 'Numele nu poate depăși 200 de caractere'),
  
  orderId: z.string()
    .min(1, 'Comanda este obligatorie'),

  productId: z.string().optional().or(z.literal('')),
  
  status: z.enum(['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'], {
    message: 'Status invalid',
  }),

  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional().or(z.literal('')),
  
  assignedTo: z.string().optional().or(z.literal('')),

  printMethodId: z.string().optional().or(z.literal('')),

  materialId: z.string().optional().or(z.literal('')),

  machineId: z.string().optional().or(z.literal('')),

  quantity: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? undefined : Number(val)),
    z.number().positive('Cantitatea trebuie să fie pozitivă').optional(),
  ),

  bwPages: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? undefined : Number(val)),
    z.number().nonnegative('Paginile alb-negru nu pot fi negative').optional(),
  ),
  
  deadline: z.string()
    .optional()
    .refine((val) => {
      if (!val || val === '') return true;
      return !isNaN(Date.parse(val));
    }, {
      message: 'Dată invalidă',
    }),
  
  notes: z.string().optional().or(z.literal('')),
});

export type JobFormData = z.infer<typeof jobFormSchema>;

// ==================== System Settings Schema ====================
export const systemSettingsFormSchema = z.object({
  company_name: z.string()
    .min(1, 'Company name is required')
    .max(100, 'Company name must be less than 100 characters'),
  
  company_email: z.string()
    .email('Invalid email format')
    .min(1, 'Company email is required'),
  
  default_currency: z.string()
    .min(1, 'Currency is required'),
  
  timezone: z.string()
    .min(1, 'Timezone is required'),
  
  low_stock_threshold: z.string()
    .min(1, 'Low stock threshold is required')
    .refine((val) => !isNaN(Number(val)) && Number(val) >= 0, {
      message: 'Low stock threshold must be a non-negative number',
    }),
});

export type SystemSettingsFormData = z.infer<typeof systemSettingsFormSchema>;

// ==================== Production Search Schema ====================
export const productionSearchFormSchema = z.object({
  search: z.string().optional().or(z.literal('')),
  priority: z.string().optional().or(z.literal('')),
});

export type ProductionSearchFormData = z.infer<typeof productionSearchFormSchema>;

// ==================== Material Consumption Schema ====================
export const materialConsumptionFormSchema = z.object({
  jobId: z.string().min(1, 'Selectează un job de producție'),
  quantity: z.number().positive('Cantitatea trebuie să fie pozitivă'),
  unit: z.enum(['liter', 'ml', 'gram', 'kg', 'unit', 'm2', 'meter', 'pcs']).optional(),
  rollWidthMeters: z.number().positive('Lățimea rolei trebuie să fie pozitivă').optional(),
});

export type MaterialConsumptionFormData = z.infer<typeof materialConsumptionFormSchema>;
