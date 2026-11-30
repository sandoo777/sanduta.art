/**
 * Models Types
 * Tipuri Prisma comune și extensii pentru modele
 */

import {
  User,
  Order,
  OrderItem,
  OrderFile,
  OrderNote,
  OrderTimeline,
  Product,
  ProductVariant,
  ProductImage,
  ProductAttribute,
  ProductMaterial,
  ProductPrintMethod,
  ProductFinishing,
  Category,
  Customer,
  CustomerNote,
  Material,
  MaterialUsage,
  ProductionJob,
  Machine,
  PrintMethod,
  FinishingOperation,
  EditorProject,
  UserRole,
  OrderStatus,
  OrderSource,
  OrderChannel,
  PaymentStatus,
  ProductionStatus,
  ProductionPriority,
  CustomerSource,
  NotificationType,
  ActivityType,
  ProductType,
  SaleUnit,
} from '@prisma/client';

// ═══════════════════════════════════════════════════════════════════════════
// PRISMA MODEL EXPORTS
// ═══════════════════════════════════════════════════════════════════════════

export type {
  User,
  Order,
  OrderItem,
  OrderFile,
  OrderNote,
  OrderTimeline,
  Product,
  ProductVariant,
  ProductImage,
  Category,
  Customer,
  CustomerNote,
  Material,
  MaterialUsage,
  ProductionJob,
};

// ═══════════════════════════════════════════════════════════════════════════
// ENUMS
// ═══════════════════════════════════════════════════════════════════════════

export {
  UserRole,
  OrderStatus,
  OrderSource,
  OrderChannel,
  PaymentStatus,
  ProductionStatus,
  ProductionPriority,
  CustomerSource,
  NotificationType,
  ActivityType,
  ProductType,
  SaleUnit,
};

// ═══════════════════════════════════════════════════════════════════════════
// MODEL EXTENSIONS (cu relații)
// ═══════════════════════════════════════════════════════════════════════════

export interface UserWithRelations extends User {
  orders?: Order[];
  productionJobs?: ProductionJob[];
  assignedOrders?: Order[];
  _count?: {
    orders: number;
    productionJobs: number;
    assignedOrders: number;
  };
}

export interface OrderWithRelations extends Order {
  customer?: Customer | null;
  user?: User | null;
  orderItems?: OrderItemWithProduct[];
  timeline?: OrderTimeline[];
  notes?: OrderNote[];
  assignedTo?: User | null;
  productionJobs?: ProductionJob[];
  files?: OrderFile[];
  _count?: {
    orderItems: number;
    files: number;
    timeline: number;
    notes?: number;
  };
}

export interface OrderItemWithProduct extends OrderItem {
  product: Product;
  variant?: ProductVariant | null;
}

export interface ProductWithRelations extends Product {
  category?: Category | null;
  defaultPrintMethod?: PrintMethod | null;
  defaultMaterial?: Material | null;
  images?: ProductImage[];
  variants?: ProductVariant[];
  attributes?: ProductAttribute[];
  materials?: ProductMaterial[];
  printMethods?: ProductPrintMethod[];
  finishing?: ProductFinishing[];
  productionJobs?: ProductionJob[];
  editorProjects?: EditorProject[];
  _count?: {
    variants: number;
    orderItems: number;
    materials?: number;
    printMethods?: number;
    finishing?: number;
  };
}

export interface CategoryWithRelations extends Category {
  parent?: Category | null;
  children?: Category[];
  products?: Product[];
  _count?: {
    products: number;
    children: number;
  };
}

/**
 * Category Tree Node - Recursive structure for hierarchical categories
 * Used by /api/categories/tree endpoint
 */
export interface CategoryTreeNode {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  image: string | null;
  color: string | null;
  icon: string | null;
  order: number;
  active: boolean;
  featured: boolean;
  productCount: number;
  children: CategoryTreeNode[];
  parentId?: string | null;
}

/**
 * Category with children (for hooks and components)
 * Lightweight version for navigation and filters
 */
export interface CategoryWithChildren extends Category {
  children?: CategoryWithChildren[];
}

export interface ProductionJobWithRelations extends ProductionJob {
  order: Order;
  assignedTo?: User | null;
  machine?: Machine | null;
  materials?: MaterialConsumption[];
}

export interface MaterialWithRelations extends Material {
  consumptions?: MaterialConsumption[];
  _count?: {
    consumptions: number;
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// HELPER TYPES
// ═══════════════════════════════════════════════════════════════════════════

export interface MaterialConsumption {
  id: string;
  materialId: string;
  material?: Material;
  quantity: number;
  jobId: string;
  job?: ProductionJob;
  createdAt: Date;
}

export interface Address {
  street: string;
  city: string;
  state?: string;
  postalCode: string;
  country: string;
}

export interface ContactInfo {
  email: string;
  phone?: string;
  alternativePhone?: string;
}

// ═══════════════════════════════════════════════════════════════════════════
// STATUS HELPERS
// ═══════════════════════════════════════════════════════════════════════════

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: 'În așteptare',
  IN_PREPRODUCTION: 'În pre-producție',
  IN_DESIGN: 'În design',
  IN_PRODUCTION: 'În producție',
  IN_PRINTING: 'În print',
  QUALITY_CHECK: 'Control calitate',
  READY_FOR_DELIVERY: 'Gata pentru livrare',
  DELIVERED: 'Livrată',
  CANCELLED: 'Anulată',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  PENDING: 'Neplatită',
  PAID: 'Platită',
  FAILED: 'Eșuată',
  REFUNDED: 'Rambursată',
};

export const PRODUCTION_STATUS_LABELS: Record<ProductionStatus, string> = {
  PENDING: 'Planificată',
  IN_PROGRESS: 'În lucru',
  ON_HOLD: 'În așteptare',
  COMPLETED: 'Finalizată',
  CANCELED: 'Anulată',
};


// ═══════════════════════════════════════════════════════════════════════════
// TYPE GUARDS
// ═══════════════════════════════════════════════════════════════════════════

export function isOrderWithRelations(order: Order | OrderWithRelations): order is OrderWithRelations {
  return 'orderItems' in order || 'customer' in order;
}

export function isProductWithRelations(product: Product | ProductWithRelations): product is ProductWithRelations {
  return 'category' in product || 'variants' in product;
}

export function hasOrderItems(order: Order | OrderWithRelations): order is OrderWithRelations {
  return 'orderItems' in order && Array.isArray(order.orderItems);
}
