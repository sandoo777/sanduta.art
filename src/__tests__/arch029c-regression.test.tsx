import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PlatformSettingsPage from '@/app/admin/settings/platform/page';
import { useCheckout } from '@/modules/checkout/useCheckout';
import {
  sendAdminOrderNotification,
  sendOrderConfirmation,
} from '@/modules/checkout/sendOrderConfirmation';

const mockClearCart = vi.fn();

vi.mock('@/modules/cart/cartStore', () => ({
  useCartStore: () => ({
    getTotals: () => ({
      subtotal: 220,
      discount: 20,
      vat: 30,
      shipping: 15,
    }),
    clearCart: mockClearCart,
  }),
}));

vi.mock('@/modules/checkout/sendOrderConfirmation', () => ({
  sendOrderConfirmation: vi.fn().mockResolvedValue({ success: true }),
  sendAdminOrderNotification: vi.fn().mockResolvedValue({ success: true }),
}));

describe('ARCH-029C regression checks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClearCart.mockClear();
  });

  it('loads platform settings and persists edited values', async () => {
    const user = userEvent.setup();
    const initialSettings = {
      general: {
        platformName: 'Sanduta Art',
        logo: '/logo.png',
        brandColors: { primary: '#1d4ed8', secondary: '#0f172a', accent: '#f59e0b' },
        timezone: 'Europe/Bucharest',
        dateFormat: 'DD/MM/YYYY',
        languages: ['ro', 'en'],
        defaultLanguage: 'ro',
      },
      business: {
        companyName: 'Sanduta SRL',
        cui: 'RO12345678',
        registrationNumber: 'J12/123/2024',
        address: 'Str. Libertății 12',
        phone: '+40721234567',
        email: 'hello@sanduta.art',
        website: 'https://sanduta.art',
      },
      financial: {
        currency: 'RON',
        vat: 19,
        bankAccount: 'RO12BANK123456',
        bankName: 'Bank',
      },
      email: {
        senderName: 'Sanduta Art',
        senderEmail: 'noreply@sanduta.art',
        replyToEmail: 'support@sanduta.art',
        notificationEmail: 'notify@sanduta.art',
      },
      notifications: {
        orderCreated: true,
        orderStatusChanged: true,
        paymentReceived: false,
        productionStarted: true,
        productionCompleted: false,
        deliveryReady: true,
      },
    };

    const fetchMock = vi.fn((url: string | URL, options?: RequestInit) => {
      if (!options?.method) {
        return Promise.resolve({
          ok: true,
          json: async () => initialSettings,
        } as Response);
      }

      return Promise.resolve({
        ok: true,
        json: async () => ({
          settings: {
            ...initialSettings,
            general: {
              ...initialSettings.general,
              platformName: JSON.parse(String(options.body)).data.platformName,
            },
          },
        }),
      } as Response);
    });

    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('alert', vi.fn());

    render(<PlatformSettingsPage />);

    expect(await screen.findByText('Setări Platformă')).toBeInTheDocument();

    const nameInput = await screen.findByDisplayValue(initialSettings.general.platformName);
    await user.clear(nameInput);
    await user.type(nameInput, 'Sanduta Studio');

    await user.click(screen.getByRole('button', { name: /salvează setările/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/settings/platform',
        expect.objectContaining({ method: 'PUT' })
      );
    });

    const lastCall = fetchMock.mock.calls.at(-1);
    expect(lastCall).toBeTruthy();
    const payload = JSON.parse(String(lastCall?.[1]?.body));
    expect(payload.section).toBe('general');
    expect(payload.data.platformName).toBe('Sanduta Studio');
    expect(global.alert).toHaveBeenCalledWith('Setările au fost salvate cu succes!');
  });

  it('creates orders and maps confirmation email payloads without altering totals', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ orderId: 'ord_123', orderNumber: '#204' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useCheckout());
    const checkoutData = {
      customer: {
        firstName: 'Maria',
        lastName: 'Popescu',
        email: 'maria@example.com',
        phone: '+40712345678',
      },
      address: {
        country: 'Romania',
        city: 'București',
        street: 'Calea Victoriei',
        number: '12',
        apt: '3B',
        postalCode: '01000',
      },
      deliveryMethod: {
        id: 'delivery',
        name: 'Curier',
        estimatedDays: '2-3 zile',
        price: 15,
      },
      paymentMethod: {
        id: 'card',
        name: 'Card',
        type: 'card' as const,
      },
      items: [
        {
          id: 'item-1',
          name: 'Pachet personalizat',
          totalPrice: 120,
          specifications: {
            quantity: 2,
            dimensions: { width: 40, height: 50, depth: 20 },
            material: { id: 'mat-1', name: 'Oak' },
          },
          priceBreakdown: {
            basePrice: 60,
          },
        },
      ],
      totals: {
        subtotal: 220,
        discount: 20,
        vat: 30,
        shipping: 15,
        total: 245,
      },
    };

    let response: Awaited<ReturnType<typeof result.current.placeOrder>>;
    await act(async () => {
      response = await result.current.placeOrder(checkoutData);
    });

    expect(response?.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/orders/create',
      expect.objectContaining({ method: 'POST' })
    );
    expect(sendOrderConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'ord_123',
        customerEmail: 'maria@example.com',
        items: [
          expect.objectContaining({
            id: 'item-1',
            quantity: 2,
            price: 60,
            totalPrice: 120,
            specifications: expect.objectContaining({
              dimensions: { width: 40, height: 50, depth: 20 },
              material: { name: 'Oak' },
            }),
          }),
        ],
      })
    );
    expect(sendAdminOrderNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        orderNumber: '#204',
        items: [expect.objectContaining({ id: 'item-1', quantity: 2 })],
      })
    );
    expect(mockClearCart).toHaveBeenCalledTimes(1);
  });
});
