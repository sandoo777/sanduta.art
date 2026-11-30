'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Table } from '@/components/ui/Table';
import type { Column } from '@/components/ui/Table.types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Search, RefreshCw } from 'lucide-react';
import { fetchUsers } from '@/lib/api/endpoints';

// Helper functions pentru status mapping
const getStatusVariant = (status: string) => {
  const variants: Record<string, 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info'> = {
    PENDING: 'warning',
    IN_PREPRODUCTION: 'info',
    IN_DESIGN: 'info',
    IN_PRODUCTION: 'primary',
    IN_PRINTING: 'primary',
    QUALITY_CHECK: 'warning',
    READY_FOR_DELIVERY: 'success',
    DELIVERED: 'success',
    CANCELLED: 'danger',
  };
  return variants[status] || 'default';
};

const getStatusLabel = (status: string) => {
  const labels: Record<string, string> = {
    PENDING: 'În așteptare',
    IN_PREPRODUCTION: 'Preproducție',
    IN_DESIGN: 'În design',
    IN_PRODUCTION: 'În producție',
    IN_PRINTING: 'La imprimare',
    QUALITY_CHECK: 'Control calitate',
    READY_FOR_DELIVERY: 'Gata de livrare',
    DELIVERED: 'Finalizat',
    CANCELLED: 'Anulat',
  };
  return labels[status] || status;
};

const getPaymentVariant = (status: string) => {
  const variants: Record<string, 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'info'> = {
    PENDING: 'warning',
    PAID: 'success',
    FAILED: 'danger',
    REFUNDED: 'info',
  };
  return variants[status] || 'default';
};

const getPaymentLabel = (status: string) => {
  const labels: Record<string, string> = {
    PENDING: 'În așteptare',
    PAID: 'Plătit',
    FAILED: 'Eșuat',
    REFUNDED: 'Rambursat',
  };
  return labels[status] || status;
};

/** Computes per-unit material cost from a MaterialUsage row */
function computeUsageCost(usage: MaterialUsageSummary): number {
  return Number(usage.cost ?? 0);
}

/** Aggregates all material usages from all production jobs of an order */
function aggregateOrderMaterials(jobs: OrderListItem['productionJobs']) {
  if (!jobs || jobs.length === 0) return { names: [], totalCost: 0, totalUsed: 0, unit: '' };

  const allUsages = jobs.flatMap((j) => j.materialUsages ?? []);
  if (allUsages.length === 0) return { names: [], totalCost: 0, totalUsed: 0, unit: '' };

  const totalCost = allUsages.reduce((sum, u) => sum + computeUsageCost(u), 0);
  const totalUsed = allUsages.reduce((sum, u) => sum + u.totalUsed, 0);
  const names = [...new Set(allUsages.map((u) => u.material.name))];
  // Use first unit as representative (most orders have a single material type)
  const unit = allUsages[0]?.unit ?? '';

  return { names, totalCost, totalUsed, unit };
}

interface MaterialUsageSummary {
  id: string;
  quantity: number;
  unit: string;
  wastePercent: number;
  totalUsed: number;
  cost: number;
  material: {
    id: string;
    name: string;
    category: { id: string; name: string } | null;
    pricePerSqm: number | null;
    pricePerMeter: number | null;
    pricePerUnit: number | null;
  };
}

interface RawApiOrder {
  id: string;
  orderNumber?: string;
  totalPrice?: number;
  total?: number;
  currency?: string;
  customer?: { name: string; email: string; phone?: string };
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  dueDate?: string | null;
  estimatedDeliveryDate?: string | null;
  assignedTo?: { id: string; name: string; email: string } | null;
  status: string;
  paymentStatus?: string;
  createdAt: string;
  user?: { name: string; email: string };
  orderItems?: { product: { name: string }; quantity: number }[];
  productionJobs?: OrderListItem['productionJobs'];
}

interface OrderListItem {
  id: string;
  orderNumber?: string;
  total: number;
  currency: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  dueDate: string | null;
  estimatedDeliveryDate: string | null;
  assignedTo: { id: string; name: string; email: string } | null;
  status: string;
  paymentStatus: string;
  createdAt: string;
  user?: { name: string; email: string };
  orderItems: { product: { name: string }; quantity: number }[];
  productionJobs?: Array<{
    id: string;
    name: string;
    status: string;
    estimatedMinutes?: number | null;
    estimatedCost?: string | null;
    outsourcedCost?: string | number | null;
    outsourcedProfit?: string | number | null;
    printMethod?: {
      id: string;
      name: string;
      isOutsourced?: boolean;
      termenFurnizor?: string | null;
    } | null;
    machine?: { id: string; name: string; equipmentType: string; status: string } | null;
    materialUsages?: MaterialUsageSummary[];
  }>;
}

function aggregateOutsource(jobs: OrderListItem['productionJobs']) {
  const outsourcedJobs = (jobs ?? []).filter((job) => job.printMethod?.isOutsourced);
  if (outsourcedJobs.length === 0) {
    return { suppliers: [] as string[], totalSupplierCost: 0, totalProfit: 0 };
  }

  const suppliers = [...new Set(outsourcedJobs.map((job) => job.printMethod?.name || 'Outsource'))];
  const totalSupplierCost = outsourcedJobs.reduce((sum, job) => sum + Number(job.outsourcedCost ?? 0), 0);
  const totalProfit = outsourcedJobs.reduce((sum, job) => sum + Number(job.outsourcedProfit ?? 0), 0);

  return { suppliers, totalSupplierCost, totalProfit };
}

interface PaginationState {
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export default function OrdersList() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [filteredOrders, setFilteredOrders] = useState<OrderListItem[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [assignedFilter, setAssignedFilter] = useState('all');
  const [deadlineFilter, setDeadlineFilter] = useState('all');
  const [responsibleUsers, setResponsibleUsers] = useState<Array<{ id: string; name: string | null }>>([]);
  const [loading, setLoading] = useState(false);
  const [, setError] = useState<string | null>(null);
  const [pagination, setPagination] = useState<PaginationState>({
    page: 1,
    limit: 100,
    totalCount: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: false,
  });

  const resetAllFilters = () => {
    setSearchTerm('');
    setStatusFilter('all');
    setPaymentFilter('all');
    setAssignedFilter('all');
    setDeadlineFilter('all');
  };

  const filterOrders = useCallback(() => {
    let filtered = [...orders];

    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter(
        (order) =>
          order.id.toLowerCase().includes(term) ||
          order.orderNumber?.toLowerCase().includes(term) ||
          order.customerName.toLowerCase().includes(term) ||
          order.customerEmail.toLowerCase().includes(term) ||
          order.customerPhone.toLowerCase().includes(term)
      );
    }

    if (statusFilter !== 'all') {
      filtered = filtered.filter((order) => order.status === statusFilter);
    }

    if (paymentFilter !== 'all') {
      filtered = filtered.filter((order) => order.paymentStatus === paymentFilter);
    }

    if (assignedFilter !== 'all') {
      filtered = filtered.filter((order) => assignedFilter === 'unassigned'
        ? !order.assignedTo
        : order.assignedTo?.id === assignedFilter);
    }

    if (deadlineFilter !== 'all') {
      const now = new Date();
      const endOfToday = new Date(now);
      endOfToday.setHours(23, 59, 59, 999);
      const startOfToday = new Date(now);
      startOfToday.setHours(0, 0, 0, 0);

      filtered = filtered.filter((order) => {
        if (deadlineFilter === 'no_due') return !order.dueDate;
        if (!order.dueDate) return false;
        const due = new Date(order.dueDate);
        if (deadlineFilter === 'overdue') {
          return due < now && order.status !== 'DELIVERED' && order.status !== 'CANCELLED';
        }
        if (deadlineFilter === 'today') return due >= startOfToday && due <= endOfToday;
        if (deadlineFilter === 'upcoming') return due > endOfToday;
        return true;
      });
    }

    setFilteredOrders(filtered);
  }, [orders, searchTerm, statusFilter, paymentFilter, assignedFilter, deadlineFilter]);

  useEffect(() => {
    void fetchUsers({ limit: 100 }).then((response) => {
      if (response.success && Array.isArray(response.data)) {
        setResponsibleUsers(response.data.map((user) => ({ id: user.id, name: user.name })));
      }
    });
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void fetchOrders();
    }, searchTerm ? 250 : 0);

    return () => window.clearTimeout(timeout);
  }, [searchTerm, statusFilter, assignedFilter, deadlineFilter]);

  useEffect(() => {
    filterOrders();
  }, [filterOrders]);

  const fetchOrders = async (overrides?: {
    search?: string;
    status?: string;
    assignedTo?: string;
    deadline?: string;
  }) => {
    setLoading(true);
    setError(null);
    
    try {
      const effectiveSearch = overrides?.search ?? searchTerm;
      const effectiveStatus = overrides?.status ?? statusFilter;
      const effectiveAssigned = overrides?.assignedTo ?? assignedFilter;
      const effectiveDeadline = overrides?.deadline ?? deadlineFilter;

      const params = new URLSearchParams({ limit: '100' });
      if (effectiveSearch.trim()) params.set('search', effectiveSearch.trim());
      if (effectiveStatus !== 'all') params.set('status', effectiveStatus);
      if (effectiveAssigned !== 'all') params.set('assignedTo', effectiveAssigned);
      if (effectiveDeadline !== 'all') params.set('deadline', effectiveDeadline);

      const response = await fetch(`/api/admin/orders?${params.toString()}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch orders: ${response.status}`);
      }

      const data = await response.json();
      
      // Transform data to match OrderListItem interface
      const transformedOrders: OrderListItem[] = data.orders.map((order: RawApiOrder) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        total: Number(order.totalPrice ?? order.total ?? 0),
        currency: order.currency || 'MDL',
        customerName: order.customerName || order.customer?.name || 'Unknown',
        customerEmail: order.customerEmail || order.customer?.email || 'Unknown',
        customerPhone: order.customerPhone || order.customer?.phone || '',
        dueDate: order.dueDate ?? null,
        estimatedDeliveryDate: order.estimatedDeliveryDate ?? null,
        assignedTo: order.assignedTo ?? null,
        status: order.status,
        paymentStatus: order.paymentStatus || 'PENDING',
        createdAt: order.createdAt,
        user: order.user,
        orderItems: order.orderItems || [],
        productionJobs: order.productionJobs || [],
      }));

      setOrders(transformedOrders);
      setPagination((prev) => ({
        ...prev,
        totalCount: data.totalCount,
        totalPages: data.totalPages,
        hasNextPage: data.page < data.totalPages,
        hasPreviousPage: data.page > 1,
      }));

      if (data.pagination) setPagination(data.pagination);
    } catch (err) {
      console.error('Error fetching orders:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch orders');
    } finally {
      setLoading(false);
    }
  };

  const columns: Column<OrderListItem>[] = [
    {
      key: 'orderNumber',
      label: 'Comandă',
      render: (order) => (
        <div className="font-mono text-sm font-semibold">
          #{order.orderNumber || order.id.slice(-8)}
        </div>
      ),
    },
    {
      key: 'customer',
      label: 'Client',
      render: (order) => (
        <div>
          <div className="font-medium text-sm">{order.customerName}</div>
          <div className="text-gray-500 text-xs">{order.customerEmail}</div>
        </div>
      ),
    },
    {
      key: 'total',
      label: 'Total',
      sortable: true,
      render: (order) => {
        const normalizedTotal = Number(order.total ?? 0);
        const displayTotal = Number.isFinite(normalizedTotal) ? normalizedTotal : 0;

        return (
          <span className="whitespace-nowrap font-semibold">
            {displayTotal.toFixed(2)} {order.currency || 'MDL'}
          </span>
        );
      },
    },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      render: (order) => (
        <Badge variant={getStatusVariant(order.status)}>
          {getStatusLabel(order.status)}
        </Badge>
      ),
    },
    {
      key: 'production',
      label: 'Producție',
      render: (order) => {
        const jobs = order.productionJobs ?? [];
        if (jobs.length === 0) return <span className="text-xs text-gray-400">-</span>;
        const machines = jobs.filter((j) => j.machine).map((j) => j.machine!);
        const uniqueMachines = machines.filter(
          (m, i, arr) => arr.findIndex((x) => x.id === m.id) === i
        );
        return (
          <div className="space-y-1">
            {uniqueMachines.slice(0, 2).map((m) => (
              <div key={m.id} className="flex items-center gap-1">
                <span
                  className={`inline-block w-2 h-2 rounded-full flex-shrink-0 ${
                    m.status === 'AVAILABLE' ? 'bg-green-500' :
                    m.status === 'BUSY'      ? 'bg-amber-500' : 'bg-red-400'
                  }`}
                />
                <span className="text-xs text-gray-700 truncate max-w-[100px]">{m.name}</span>
              </div>
            ))}
            {uniqueMachines.length > 2 && (
              <span className="text-xs text-gray-400">+{uniqueMachines.length - 2} mai multe</span>
            )}
            {uniqueMachines.length === 0 && (
              <span className="text-xs text-gray-400">{jobs.length} job{jobs.length > 1 ? 'uri' : ''}</span>
            )}
          </div>
        );
      },
    },
    {
      key: 'materials',
      label: 'Materiale',
      render: (order) => {
        const { names, totalCost, totalUsed, unit } = aggregateOrderMaterials(order.productionJobs);
        if (names.length === 0) return <span className="text-xs text-gray-400">-</span>;
        const unitLabel = unit === 'sqm' ? 'm²' : unit === 'meter' ? 'm' : 'buc';
        return (
          <div className="space-y-1">
            {names.slice(0, 2).map((name) => (
              <span
                key={name}
                className="inline-block rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-700 truncate max-w-[110px]"
                title={name}
              >
                {name}
              </span>
            ))}
            {names.length > 2 && (
              <span className="text-xs text-gray-400">+{names.length - 2}</span>
            )}
            <div className="flex flex-wrap gap-1 mt-0.5">
              {totalUsed > 0 && (
                <span className="inline-block rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                  {totalUsed.toFixed(2)} {unitLabel}
                </span>
              )}
              {totalCost > 0 && (
                <span className="inline-block rounded-full bg-violet-50 border border-violet-200 px-2 py-0.5 text-[11px] font-medium text-violet-700">
                  {totalCost.toFixed(2)} MDL
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'paymentStatus',
      label: 'Plată',
      render: (order) => (
        <Badge variant={getPaymentVariant(order.paymentStatus)}>
          {getPaymentLabel(order.paymentStatus)}
        </Badge>
      ),
    },
    {
      key: 'outsource',
      label: 'Outsource',
      render: (order) => {
        const { suppliers, totalSupplierCost, totalProfit } = aggregateOutsource(order.productionJobs);
        if (suppliers.length === 0) return <span className="text-xs text-gray-400">-</span>;
        return (
          <div className="space-y-1">
            {suppliers.slice(0, 2).map((supplier) => (
              <span
                key={supplier}
                className="inline-block rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-medium text-blue-700 truncate max-w-[110px]"
                title={supplier}
              >
                {supplier}
              </span>
            ))}
            {suppliers.length > 2 && (
              <span className="text-xs text-gray-400">+{suppliers.length - 2}</span>
            )}
            <div className="flex flex-wrap gap-1 mt-0.5">
              {totalSupplierCost > 0 && (
                <span className="inline-block rounded-full bg-violet-50 border border-violet-200 px-2 py-0.5 text-[11px] font-medium text-violet-700">
                  {totalSupplierCost.toFixed(2)} MDL
                </span>
              )}
              {totalProfit > 0 && (
                <span className="inline-block rounded-full bg-green-50 border border-green-200 px-2 py-0.5 text-[11px] font-medium text-green-700">
                  {totalProfit.toFixed(2)} MDL
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'assignedTo',
      label: 'Responsabil',
      render: (order) => (
        <div className="text-sm">
          {order.assignedTo ? order.assignedTo.name : <span className="text-gray-500">Neatribuit</span>}
        </div>
      ),
    },
    {
      key: 'createdAt',
      label: 'Creată la',
      sortable: true,
      render: (order) => {
        const date = new Date(order.createdAt);
        return <span className="whitespace-nowrap">{date.toLocaleString('ro-RO')}</span>;
      },
    },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="mb-4 flex flex-col gap-4 md:flex-row md:items-center">
        <h1 className="text-xl font-semibold">Comenzi</h1>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => {
              resetAllFilters();
              void fetchOrders();
            }}
            disabled={loading}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Reîncarcă
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              resetAllFilters();
              void fetchOrders({ search: '', status: 'all', assignedTo: 'all', deadline: 'all' });
            }}
            disabled={loading}
          >
            Resetează filtrele
          </Button>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="orders-search" className="block text-sm font-medium text-gray-700">Căutare</label>
          <div className="relative mt-1">
            <Input
              id="orders-search"
              placeholder="Caută după ID, nume client, email..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              disabled={loading}
            />
            <div className="absolute inset-y-0 right-0 flex items-center pr-3">
              <Search className="h-5 w-5 text-gray-400" />
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="orders-status-filter" className="block text-sm font-medium text-gray-700">Status</label>
          <select
            id="orders-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            disabled={loading}
            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
          >
            <option value="all">Toate</option>
            <option value="PENDING">În așteptare</option>
            <option value="IN_PREPRODUCTION">Preproducție</option>
            <option value="IN_DESIGN">În design</option>
            <option value="IN_PRODUCTION">În producție</option>
            <option value="IN_PRINTING">La imprimare</option>
            <option value="QUALITY_CHECK">Control calitate</option>
            <option value="READY_FOR_DELIVERY">Gata de livrare</option>
            <option value="DELIVERED">Finalizat</option>
            <option value="CANCELLED">Anulat</option>
          </select>
        </div>

        <div>
          <label htmlFor="orders-payment-filter" className="block text-sm font-medium text-gray-700">Plată</label>
          <select
            id="orders-payment-filter"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            disabled={loading}
            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
          >
            <option value="all">Toate</option>
            <option value="PENDING">În așteptare</option>
            <option value="PAID">Plătit</option>
            <option value="FAILED">Eșuat</option>
            <option value="REFUNDED">Rambursat</option>
          </select>
        </div>

        <div>
          <label htmlFor="orders-assigned-filter" className="block text-sm font-medium text-gray-700">Responsabil</label>
          <select
            id="orders-assigned-filter"
            value={assignedFilter}
            onChange={(e) => setAssignedFilter(e.target.value)}
            disabled={loading}
            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
          >
            <option value="all">Toate</option>
            <option value="unassigned">Neatribuit</option>
            {responsibleUsers.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="orders-deadline-filter" className="block text-sm font-medium text-gray-700">Termen limită</label>
          <select
            id="orders-deadline-filter"
            value={deadlineFilter}
            onChange={(e) => setDeadlineFilter(e.target.value)}
            disabled={loading}
            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
          >
            <option value="all">Toate</option>
            <option value="no_due">Fără termen</option>
            <option value="overdue">Depășit</option>
            <option value="today">Astăzi</option>
            <option value="upcoming">Viitor</option>
          </select>
        </div>
      </div>

      <div className="mb-4">
        <Table
          columns={columns}
          data={filteredOrders}
          loading={loading}
          rowClassName="cursor-pointer transition-colors hover:bg-gray-50"
          onRowClick={(order) => router.push(`/admin/orders/${order.id}`)}
        />
      </div>

      <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
        <div className="text-sm text-gray-500">
          Afișare {pagination.page * pagination.limit - pagination.limit + 1} -{' '}
          {pagination.page * pagination.limit} din {pagination.totalCount} comenzi
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setPagination((prev) => ({ ...prev, page: 1 }));
              void fetchOrders();
            }}
            disabled={loading || pagination.page === 1}
          >
            Prima
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setPagination((prev) => ({ ...prev, page: prev.page - 1 }));
              void fetchOrders();
            }}
            disabled={loading || !pagination.hasPreviousPage}
          >
            Anterioară
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setPagination((prev) => ({ ...prev, page: prev.page + 1 }));
              void fetchOrders();
            }}
            disabled={loading || !pagination.hasNextPage}
          >
            Următoare
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setPagination((prev) => ({ ...prev, page: pagination.totalPages }));
              void fetchOrders();
            }}
            disabled={loading || pagination.page === pagination.totalPages}
          >
            Ultima
          </Button>
        </div>
      </div>
    </div>
  );
}
