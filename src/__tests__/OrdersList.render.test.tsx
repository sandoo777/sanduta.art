import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/lib/api/endpoints', () => ({
  fetchUsers: vi.fn().mockResolvedValue({ success: true, data: [{ id: 'op-1', name: 'Operator One' }] }),
}));

vi.mock('@/components/ui/Table', () => ({
  Table: ({ columns, data }: { columns: Array<{ label: string }>; data: unknown[] }) => (
    <div data-testid="orders-table">
      <span>{columns.map((column) => column.label).join('|')}</span>
      <span>{data.length} rows</span>
    </div>
  ),
}));

import OrdersList from '@/app/admin/orders/OrdersList';

describe('CRM-040 OrdersList render', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        orders: [{
          id: 'order-1',
          orderNumber: 'ORD-001',
          customerName: 'Client Test',
          customerPhone: '069000000',
          customerEmail: 'client@test.local',
          totalPrice: 100,
          status: 'PENDING',
          paymentStatus: 'PENDING',
          dueDate: null,
          assignedTo: null,
          createdAt: '2026-11-23T10:00:00.000Z',
          orderItems: [],
          productionJobs: [],
        }],
        pagination: {
          page: 1,
          limit: 100,
          totalCount: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
    }));
  });

  it('renders the complete queue controls and table', () => {
    render(<OrdersList />);

    expect(screen.getByRole('heading', { name: 'Comenzi' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Caută după/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Status$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Plată$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Responsabil/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Termen limită/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resetează filtrele/i })).toBeInTheDocument();
    expect(screen.getByTestId('orders-table')).toBeInTheDocument();
  });
});
