'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

type ChannelValue = 'WALK_IN' | 'PHONE' | 'EMAIL';

type Customer = {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  company?: string | null;
};

type Product = {
  id: string;
  name: string;
  price: number | string;
};

type OrderLine = {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  variantId?: string;
  dimensions?: string;
  material?: string;
  notes?: string;
};

type QuoteLine = {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

type QuoteResponse = {
  subtotal: number;
  total: number;
  currency: string;
  items: QuoteLine[];
};

function generateLineId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `offline-order-${crypto.randomUUID()}`;
  }

  return `offline-order-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function OperatorOfflineOrderPage() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [channel, setChannel] = useState<ChannelValue>('WALK_IN');

  const [customerQuery, setCustomerQuery] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerError, setCustomerError] = useState('');

  const [quickCustomerName, setQuickCustomerName] = useState('');
  const [quickCustomerEmail, setQuickCustomerEmail] = useState('');
  const [quickCustomerPhone, setQuickCustomerPhone] = useState('');
  const [creatingCustomer, setCreatingCustomer] = useState(false);

  const [productQuery, setProductQuery] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [lineItems, setLineItems] = useState<OrderLine[]>([]);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [pricingError, setPricingError] = useState('');
  const [isQuoting, setIsQuoting] = useState(false);

  const [dueDate, setDueDate] = useState('');
  const [productionNotes, setProductionNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitIdempotencyKey, setSubmitIdempotencyKey] = useState<string | null>(null);
  const [isTimeoutError, setIsTimeoutError] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [success, setSuccess] = useState<{ orderId: string; orderNumber: string } | null>(null);

  const canAdvanceToStep2 = !!selectedCustomer;
  const canAdvanceToStep3 = lineItems.length > 0 && !!quote;

  const stepTitle = useMemo(() => {
    if (step === 1) return 'Pas 1: Client + Canal';
    if (step === 2) return 'Pas 2: Produse si pret';
    return 'Pas 3: Confirmare';
  }, [step]);

  function invalidateSubmitKey() {
    setSubmitIdempotencyKey(null);
    setIsTimeoutError(false);
  }

  async function searchCustomers() {
    setCustomerError('');
    try {
      const response = await fetch(`/api/operator/customers?q=${encodeURIComponent(customerQuery)}`);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Nu am putut cauta clientii');
      }
      setCustomers(data.customers || []);
    } catch (error) {
      setCustomerError(error instanceof Error ? error.message : 'Eroare la cautare clienti');
    }
  }

  async function createQuickCustomer() {
    setCreatingCustomer(true);
    setCustomerError('');
    try {
      const response = await fetch('/api/operator/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: quickCustomerName,
          email: quickCustomerEmail,
          phone: quickCustomerPhone,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Nu am putut crea clientul');
      }

      setSelectedCustomer(data.customer);
      setCustomers((prev) => [data.customer, ...prev.filter((c) => c.id !== data.customer.id)]);
      invalidateSubmitKey();
      setQuickCustomerName('');
      setQuickCustomerEmail('');
      setQuickCustomerPhone('');
    } catch (error) {
      setCustomerError(error instanceof Error ? error.message : 'Eroare la creare client');
    } finally {
      setCreatingCustomer(false);
    }
  }

  async function searchProducts() {
    setPricingError('');
    const response = await fetch(`/api/products/search?q=${encodeURIComponent(productQuery)}&limit=12`);
    const data = await response.json();
    if (!response.ok) {
      setPricingError(data.error || 'Nu am putut incarca produsele');
      return;
    }
    setProducts((data.products || []).map((product: any) => ({
      id: product.id,
      name: product.name,
      price: product.price,
    })));
  }

  function addProductLine(product: Product) {
    setLineItems((prev) => [
      ...prev,
      {
        id: generateLineId(),
        productId: product.id,
        productName: product.name,
        quantity: 1,
        dimensions: '',
        material: '',
        notes: '',
      },
    ]);
    invalidateSubmitKey();
    setQuote(null);
  }

  function updateLine(id: string, patch: Partial<OrderLine>) {
    setLineItems((prev) => prev.map((line) => (line.id === id ? { ...line, ...patch } : line)));
    invalidateSubmitKey();
    setQuote(null);
  }

  function removeLine(id: string) {
    setLineItems((prev) => prev.filter((line) => line.id !== id));
    invalidateSubmitKey();
    setQuote(null);
  }

  async function recalculateQuote() {
    setIsQuoting(true);
    setPricingError('');
    try {
      const response = await fetch('/api/operator/orders/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: lineItems.map((line) => ({
            productId: line.productId,
            quantity: Number(line.quantity),
            variantId: line.variantId || undefined,
            dimensions: line.dimensions,
            material: line.material,
            notes: line.notes,
          })),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Nu am putut calcula pretul');
      }
      setQuote(data);
    } catch (error) {
      setPricingError(error instanceof Error ? error.message : 'Eroare la calcul pret');
      setQuote(null);
    } finally {
      setIsQuoting(false);
    }
  }

  async function submitOrder() {
    if (!selectedCustomer) {
      setSubmitError('Clientul este obligatoriu.');
      return;
    }

    setIsSubmitting(true);
    setIsTimeoutError(false);
    setSubmitError('');
    const idempotencyKey = submitIdempotencyKey || generateIdempotencyKey();
    if (!submitIdempotencyKey) {
      setSubmitIdempotencyKey(idempotencyKey);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch('/api/operator/orders/quick-create', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({
          customerId: selectedCustomer.id,
          channel,
          dueDate: dueDate || undefined,
          productionNotes,
          items: lineItems.map((line) => ({
            productId: line.productId,
            quantity: Number(line.quantity),
            variantId: line.variantId || undefined,
            dimensions: line.dimensions,
            material: line.material,
            notes: line.notes,
          })),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409 && data?.code === 'IDEMPOTENCY_PAYLOAD_MISMATCH') {
          throw new Error('Cheia de retry este legata de date mai vechi. Modifica datele sau reincearca salvarea.');
        }

        if (response.status === 403 && data?.code === 'IDEMPOTENCY_KEY_FORBIDDEN') {
          throw new Error('Cheia de retry este asociata altei sesiuni. Reincarca pagina si trimite din nou comanda.');
        }

        throw new Error(data.error || 'Nu am putut salva comanda');
      }

      setSuccess({ orderId: data.orderId, orderNumber: data.orderNumber });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        setIsTimeoutError(true);
        setSubmitError('Cererea a depasit timpul limita. Datele au fost pastrate. Apasa din nou pentru retry sigur.');
      } else {
        setSubmitError(error instanceof Error ? error.message : 'Eroare la salvare comanda');
      }
    } finally {
      clearTimeout(timeout);
      setIsSubmitting(false);
    }
  }

  function onRetrySubmit() {
    submitOrder();
  }

  function clearSubmitError() {
    setSubmitError('');
    setIsTimeoutError(false);
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Comanda offline rapida</h1>
        <span className="text-sm text-gray-500">{stepTitle}</span>
      </div>

      {success ? (
        <div className="rounded-lg border border-green-200 bg-green-50 p-4 space-y-2">
          <p className="font-semibold text-green-900">Comanda a fost salvata.</p>
          <p className="text-green-800">Numar comanda: {success.orderNumber}</p>
          <p className="text-green-700 text-sm">ID comanda: {success.orderId}</p>
          <div className="flex flex-wrap gap-3 text-sm">
            <Link href="/operator" className="text-green-900 underline">
              Inapoi in Dashboard Operator
            </Link>
            <a href={`/admin/orders/${success.orderId}`} className="text-green-900 underline">
              Deschide detalii comanda (daca ai acces)
            </a>
          </div>
        </div>
      ) : null}

      {step === 1 && (
        <section className="space-y-6 rounded-lg bg-white p-6 shadow">
          <div className="space-y-2">
            <label className="block text-sm font-medium text-gray-700">Canal comanda</label>
            <select
              value={channel}
              onChange={(e) => {
                invalidateSubmitKey();
                setChannel(e.target.value as ChannelValue);
              }}
              className="w-full rounded-md border border-gray-300 px-3 py-2"
            >
              <option value="WALK_IN">Walk-in</option>
              <option value="PHONE">Phone</option>
              <option value="EMAIL">Email</option>
            </select>
          </div>

          <div className="space-y-3">
            <h2 className="text-lg font-semibold">Cauta client</h2>
            <div className="flex gap-2">
              <input
                value={customerQuery}
                onChange={(e) => setCustomerQuery(e.target.value)}
                placeholder="Nume / telefon / email"
                className="flex-1 rounded-md border border-gray-300 px-3 py-2"
              />
              <button onClick={searchCustomers} className="rounded-md bg-blue-600 px-4 py-2 text-white">Cauta</button>
            </div>
            <div className="max-h-52 overflow-auto rounded border border-gray-200">
              {customers.map((customer) => (
                <button
                  key={customer.id}
                  onClick={() => {
                    invalidateSubmitKey();
                    setSelectedCustomer(customer);
                  }}
                  className={`block w-full border-b border-gray-100 px-3 py-2 text-left hover:bg-gray-50 ${selectedCustomer?.id === customer.id ? 'bg-blue-50' : ''}`}
                >
                  <p className="font-medium">{customer.name}</p>
                  <p className="text-xs text-gray-600">{customer.phone || '-'} | {customer.email}</p>
                </button>
              ))}
              {customers.length === 0 ? <p className="p-3 text-sm text-gray-500">Niciun client incarcat.</p> : null}
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-lg font-semibold">Creeaza client rapid</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                value={quickCustomerName}
                onChange={(e) => setQuickCustomerName(e.target.value)}
                placeholder="Nume client"
                className="rounded-md border border-gray-300 px-3 py-2"
              />
              <input
                value={quickCustomerEmail}
                onChange={(e) => setQuickCustomerEmail(e.target.value)}
                placeholder="Email client"
                className="rounded-md border border-gray-300 px-3 py-2"
              />
              <input
                value={quickCustomerPhone}
                onChange={(e) => setQuickCustomerPhone(e.target.value)}
                placeholder="Telefon"
                className="rounded-md border border-gray-300 px-3 py-2"
              />
            </div>
            <button
              disabled={creatingCustomer}
              onClick={createQuickCustomer}
              className="rounded-md bg-gray-900 px-4 py-2 text-white disabled:opacity-60"
            >
              {creatingCustomer ? 'Se creeaza...' : 'Creeaza client'}
            </button>
          </div>

          {customerError ? <p className="text-sm text-red-600">{customerError}</p> : null}

          <div className="flex justify-end">
            <button
              disabled={!canAdvanceToStep2}
              onClick={() => setStep(2)}
              className="rounded-md bg-blue-600 px-4 py-2 text-white disabled:opacity-60"
            >
              Continua la produse
            </button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="space-y-6 rounded-lg bg-white p-6 shadow">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Produse si linii</h2>
            <button onClick={() => setStep(1)} className="text-sm text-blue-700">Inapoi la client</button>
          </div>

          <div className="flex gap-2">
            <input
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              placeholder="Cauta produs"
              className="flex-1 rounded-md border border-gray-300 px-3 py-2"
            />
            <button onClick={searchProducts} className="rounded-md bg-blue-600 px-4 py-2 text-white">Cauta</button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {products.map((product) => (
              <button
                key={product.id}
                onClick={() => addProductLine(product)}
                className="rounded border border-gray-200 p-3 text-left hover:bg-gray-50"
              >
                <p className="font-medium">{product.name}</p>
                <p className="text-xs text-gray-600">Pret lista: {Number(product.price || 0).toFixed(2)} MDL</p>
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {lineItems.map((line) => (
              <div key={line.id} className="rounded border border-gray-200 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium text-sm">{line.productName}</p>
                  <button onClick={() => removeLine(line.id)} className="text-xs text-red-700">Sterge</button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                  <input
                    type="number"
                    min={1}
                    value={line.quantity}
                    onChange={(e) => updateLine(line.id, { quantity: Number(e.target.value) || 0 })}
                    className="rounded-md border border-gray-300 px-2 py-1"
                    placeholder="Cantitate"
                  />
                  <input
                    value={line.dimensions || ''}
                    onChange={(e) => updateLine(line.id, { dimensions: e.target.value })}
                    className="rounded-md border border-gray-300 px-2 py-1"
                    placeholder="Dimensiuni"
                  />
                  <input
                    value={line.material || ''}
                    onChange={(e) => updateLine(line.id, { material: e.target.value })}
                    className="rounded-md border border-gray-300 px-2 py-1"
                    placeholder="Material"
                  />
                  <input
                    value={line.notes || ''}
                    onChange={(e) => updateLine(line.id, { notes: e.target.value })}
                    className="rounded-md border border-gray-300 px-2 py-1"
                    placeholder="Observatii"
                  />
                </div>
              </div>
            ))}

            {lineItems.length === 0 ? <p className="text-sm text-gray-500">Nu exista linii in comanda.</p> : null}
          </div>

          <div className="flex items-center gap-3">
            <button
              disabled={lineItems.length === 0 || isQuoting}
              onClick={recalculateQuote}
              className="rounded-md bg-gray-900 px-4 py-2 text-white disabled:opacity-60"
            >
              {isQuoting ? 'Se calculeaza...' : 'Calculeaza pret server'}
            </button>

            {quote ? (
              <p className="text-sm text-gray-800">Total: <span className="font-semibold">{quote.total.toFixed(2)} {quote.currency}</span></p>
            ) : null}
          </div>

          {pricingError ? <p className="text-sm text-red-600">{pricingError}</p> : null}

          <div className="flex justify-end">
            <button
              disabled={!canAdvanceToStep3}
              onClick={() => setStep(3)}
              className="rounded-md bg-blue-600 px-4 py-2 text-white disabled:opacity-60"
            >
              Continua la confirmare
            </button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="space-y-6 rounded-lg bg-white p-6 shadow">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Confirmare comanda</h2>
            <button onClick={() => setStep(2)} className="text-sm text-blue-700">Inapoi la produse</button>
          </div>

          <div className="rounded border border-gray-200 p-4 text-sm space-y-2">
            <p><span className="font-medium">Client:</span> {selectedCustomer?.name}</p>
            <p><span className="font-medium">Canal:</span> {channel}</p>
            <p><span className="font-medium">Linii:</span> {lineItems.length}</p>
            <p><span className="font-medium">Total server:</span> {quote?.total?.toFixed(2)} {quote?.currency || 'MDL'}</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="date"
              value={dueDate}
              onChange={(e) => {
                invalidateSubmitKey();
                setDueDate(e.target.value);
              }}
              className="rounded-md border border-gray-300 px-3 py-2"
            />
            <input
              value={productionNotes}
              onChange={(e) => {
                invalidateSubmitKey();
                setProductionNotes(e.target.value);
              }}
              placeholder="Observatii productie"
              className="rounded-md border border-gray-300 px-3 py-2"
            />
          </div>

          <button
            disabled={isSubmitting}
            onClick={submitOrder}
            className="rounded-md bg-green-600 px-4 py-2 text-white disabled:opacity-60"
          >
            {isSubmitting ? 'Se salveaza...' : 'Salveaza comanda offline'}
          </button>

          {submitError ? (
            <div className="space-y-2">
              <p className="text-sm text-red-600">{submitError}</p>
              <div className="flex flex-wrap gap-3">
                {isTimeoutError ? (
                  <button
                    onClick={onRetrySubmit}
                    className="rounded-md border border-gray-400 px-3 py-1 text-sm text-gray-900"
                    disabled={isSubmitting}
                  >
                    Reincearca salvarea
                  </button>
                ) : null}
                <button
                  onClick={clearSubmitError}
                  className="rounded-md border border-gray-200 px-3 py-1 text-sm text-gray-700"
                  disabled={isSubmitting}
                >
                  Inchide mesajul
                </button>
              </div>
            </div>
          ) : null}
          <p className="text-xs text-gray-500">
            Protectie UI anti dublu-click: butonul este dezactivat in timpul salvarii, iar retry-ul reutilizeaza cheia de idempotency pe server.
          </p>
        </section>
      )}
    </div>
  );
}
