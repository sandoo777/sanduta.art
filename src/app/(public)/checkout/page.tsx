'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, AlertCircle } from 'lucide-react';
import Link from 'next/link';
import { Button, Card, CardHeader, CardContent, Input } from '@/components/ui';
import { useCartStore } from '@/modules/cart/cartStore';

// Zod Schema pentru validare checkout
const checkoutSchema = z.object({
  customerName: z.string().min(3, 'Numele trebuie să conțină minim 3 caractere'),
  customerEmail: z.string().email('Adresa de email este invalidă'),
  customerPhone: z.string().regex(/^(\+373|0)[0-9]{8}$/, 'Număr de telefon invalid (ex: +373 777 888 99)'),
  deliveryMethod: z.enum(['pickup', 'delivery', 'novaposhta']),
  deliveryAddress: z.string().optional(),
  city: z.string().optional(),
  novaPoshtaWarehouse: z.string().optional(),
  paymentMethod: z.enum(['cash', 'card']),
}).refine((data) => {
  if (data.deliveryMethod === 'delivery' && !data.deliveryAddress) {
    return false;
  }
  return true;
}, {
  message: 'Adresa de livrare este obligatorie',
  path: ['deliveryAddress'],
}).refine((data) => {
  if (data.deliveryMethod === 'novaposhta' && !data.novaPoshtaWarehouse) {
    return false;
  }
  return true;
}, {
  message: 'Depozitul Nova Poshta este obligatoriu',
  path: ['novaPoshtaWarehouse'],
});

type CheckoutFormData = z.infer<typeof checkoutSchema>;

export default function CheckoutPage() {
  const router = useRouter();
  const { items, getTotals, clearCart } = useCartStore();
  const cartTotals = getTotals();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const { 
    register, 
    handleSubmit, 
    watch,
    formState: { errors } 
  } = useForm<CheckoutFormData>({
    resolver: zodResolver(checkoutSchema),
    defaultValues: {
      customerName: '',
      customerEmail: '',
      customerPhone: '',
      deliveryMethod: 'pickup',
      deliveryAddress: '',
      city: '',
      novaPoshtaWarehouse: '',
      paymentMethod: 'cash',
    }
  });

  const deliveryMethod = watch('deliveryMethod');

  // Redirect to cart if empty
  useEffect(() => {
    if (items.length === 0) {
      router.push('/cart');
    }
  }, [items.length, router]);

  const onSubmit = async (data: CheckoutFormData) => {
    setLoading(true);
    setError(null);

    try {
      // Prepară produsele
      const products = items.map((item) => {
        const quantity = item.specifications.quantity ?? 1;
        const unitPrice = item.totalPrice / quantity;

        return {
          product: {
            id: item.productId,
            name: item.name,
            price: unitPrice,
          },
          quantity,
        };
      });

      // Trimite comanda
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          products,
          total: cartTotals.total,
          customer_name: data.customerName,
          customer_email: data.customerEmail,
          customer_phone: data.customerPhone,
          delivery_method: data.deliveryMethod,
          delivery_address: data.deliveryAddress,
          city: data.city,
          novaposhta_warehouse: data.novaPoshtaWarehouse,
          payment_method: data.paymentMethod,
        }),
      });

      if (!response.ok) {
        const responseData = await response.json();
        throw new Error(responseData.error || 'Eroare la crearea comenzii');
      }

      const responseData = await response.json();
      const orderId = responseData.order.id;

      // Golește coșul
      clearCart();

      // For card payment, initiate Paynet session and redirect to payment URL
      if (data.paymentMethod === 'card') {
        const payRes = await fetch('/api/payments/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId }),
        });
        const payData = await payRes.json();

        if (payData.paymentUrl) {
          // External Paynet gateway or success page
          window.location.href = payData.paymentUrl;
          return;
        }
        // Paynet unavailable — fall through to COD success page
      }

      router.push(`/checkout/success?orderId=${orderId}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'A apărut o eroare neașteptată';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  if (items.length === 0) {
    return null;
  }

  return (
    <div className="min-h-screen bg-[#F9FAFB]">
      {/* Header */}
      <div className="bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex items-center gap-4 mb-2">
            <Link
              href="/cart"
              className="inline-flex items-center gap-2 text-sm text-gray-600 hover:text-[#0066FF] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Înapoi la coș
            </Link>
          </div>
          <h1 className="text-3xl font-bold text-gray-900">Finalizează comanda</h1>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Checkout Form - 2 columns */}
          <div className="lg:col-span-2">
            <Card>
              <CardContent className="p-6">
                {error && (
                  <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-red-600 mt-0.5 flex-shrink-0" />
                    <p className="text-red-700">{error}</p>
                  </div>
                )}

                <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
                  {/* Contact Information */}
                  <div>
                    <h2 className="text-lg font-semibold text-gray-900 mb-4">Informații de contact</h2>
                    <div className="space-y-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">
                          Nume complet <span className="text-red-500">*</span>
                        </label>
                        <Input
                          type="text"
                          placeholder="Ion Popescu"
                          {...register('customerName')}
                        />
                        {errors.customerName && (
                          <p className="mt-1 text-sm text-red-600">{errors.customerName.message}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">
                          Email <span className="text-red-500">*</span>
                        </label>
                        <Input
                          type="email"
                          placeholder="ion@example.com"
                          {...register('customerEmail')}
                        />
                        {errors.customerEmail && (
                          <p className="mt-1 text-sm text-red-600">{errors.customerEmail.message}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">
                          Telefon <span className="text-red-500">*</span>
                        </label>
                        <Input
                          type="tel"
                          placeholder="+373 777 888 99"
                          {...register('customerPhone')}
                        />
                        {errors.customerPhone && (
                          <p className="mt-1 text-sm text-red-600">{errors.customerPhone.message}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Delivery */}
                  <div className="border-t pt-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-4">Metoda de livrare</h2>
                    <div className="space-y-3">
                      <label className="flex items-center gap-3 cursor-pointer">
                        <input
                          type="radio"
                          value="pickup"
                          {...register('deliveryMethod')}
                          className="w-4 h-4 text-[#0066FF]"
                        />
                        <span className="text-gray-700">Ridicare din sediu (Chișinău)</span>
                      </label>

                      <label className="flex items-center gap-3 cursor-pointer">
                        <input
                          type="radio"
                          value="delivery"
                          {...register('deliveryMethod')}
                          className="w-4 h-4 text-[#0066FF]"
                        />
                        <span className="text-gray-700">Livrare la domiciliu</span>
                      </label>

                      <label className="flex items-center gap-3 cursor-pointer">
                        <input
                          type="radio"
                          value="novaposhta"
                          {...register('deliveryMethod')}
                          className="w-4 h-4 text-[#0066FF]"
                        />
                        <span className="text-gray-700">Nova Poshta</span>
                      </label>
                    </div>

                    {/* Conditional fields based on delivery method */}
                    {deliveryMethod === 'delivery' && (
                      <div className="mt-4 space-y-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-2">
                            Adresa de livrare <span className="text-red-500">*</span>
                          </label>
                          <Input
                            type="text"
                            placeholder="Str. Esempio, Nr. 123, Apt. 45"
                            {...register('deliveryAddress')}
                          />
                          {errors.deliveryAddress && (
                            <p className="mt-1 text-sm text-red-600">{errors.deliveryAddress.message}</p>
                          )}
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-2">
                            Oraș
                          </label>
                          <Input
                            type="text"
                            placeholder="Chișinău"
                            {...register('city')}
                          />
                          {errors.city && (
                            <p className="mt-1 text-sm text-red-600">{errors.city.message}</p>
                          )}
                        </div>
                      </div>
                    )}

                    {deliveryMethod === 'novaposhta' && (
                      <div className="mt-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-2">
                            Selectează depozitul Nova Poshta <span className="text-red-500">*</span>
                          </label>
                          <Input
                            type="text"
                            placeholder="ex: Depozitul 123"
                            {...register('novaPoshtaWarehouse')}
                          />
                          {errors.novaPoshtaWarehouse && (
                            <p className="mt-1 text-sm text-red-600">{errors.novaPoshtaWarehouse.message}</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Payment Method */}
                  <div className="border-t pt-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-4">Metoda de plată</h2>
                    <div className="space-y-3">
                      <label className="flex items-center gap-3 cursor-pointer">
                        <input
                          type="radio"
                          value="cash"
                          {...register('paymentMethod')}
                          className="w-4 h-4 text-[#0066FF]"
                        />
                        <span className="text-gray-700">Plată cu numerar</span>
                      </label>

                      <label className="flex items-center gap-3 cursor-pointer">
                        <input
                          type="radio"
                          value="card"
                          {...register('paymentMethod')}
                          className="w-4 h-4 text-[#0066FF]"
                        />
                        <span className="text-gray-700">Card de credit/debit</span>
                      </label>
                    </div>
                  </div>

                  {/* Submit Button */}
                  <div className="border-t pt-6">
                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      fullWidth
                      loading={loading}
                    >
                      Finalizează comanda
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>

          {/* Order Summary - 1 column */}
          <div className="lg:col-span-1">
            <Card className="sticky top-8">
              <CardHeader>
                <h2 className="text-lg font-semibold text-gray-900">Rezumatul comenzii</h2>
              </CardHeader>
              <CardContent>
                <div className="space-y-3 mb-6 pb-6 border-b">
                  {items.map((item) => {
                    const quantity = item.specifications.quantity ?? 1;
                    const unitPrice = item.totalPrice / quantity;

                    return (
                      <div key={item.id} className="flex justify-between text-sm">
                        <span className="text-gray-600">
                          {item.name} × {quantity}
                        </span>
                        <span className="font-medium text-gray-900">
                          {(unitPrice * quantity).toLocaleString('ro-RO', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          MDL
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between text-gray-600">
                    <span>Subtotal</span>
                    <span>
                      {cartTotals.subtotal.toLocaleString('ro-RO', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      MDL
                    </span>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>Livrare</span>
                    <span>Gratuit</span>
                  </div>
                  <div className="border-t pt-2 flex justify-between font-semibold text-lg">
                    <span>Total</span>
                    <span>
                      {cartTotals.total.toLocaleString('ro-RO', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      MDL
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
