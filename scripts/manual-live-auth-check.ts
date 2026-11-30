const base = 'http://127.0.0.1:3127';
const productionJobId = 'cmwbtnawh0000l8dijomojdso';

async function login(email: string, password: string): Promise<string> {
  const csrfRes = await fetch(`${base}/api/auth/csrf`);
  const csrfBody = (await csrfRes.json()) as { csrfToken?: string };

  if (!csrfBody.csrfToken) {
    throw new Error('No CSRF token returned by NextAuth.');
  }

  const cookie = (csrfRes.headers.getSetCookie?.() ?? []).map((value) => value.split(';')[0]).join('; ');
  const form = new URLSearchParams({
    csrfToken: csrfBody.csrfToken,
    email,
    password,
    redirect: 'false',
  });

  const response = await fetch(`${base}/api/auth/callback/credentials`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
      cookie,
      'x-forwarded-proto': 'http',
      'x-forwarded-host': '127.0.0.1:3127',
      'x-requested-with': 'XMLHttpRequest',
    },
    body: form.toString(),
    redirect: 'manual',
  });

  const sessionCookie = (response.headers.getSetCookie?.() ?? []).map((value) => value.split(';')[0]).join('; ');
  if (!sessionCookie) {
    throw new Error(`Login for ${email} did not return a session cookie.`);
  }

  return sessionCookie;
}

async function main() {
  const adminCookie = await login('admin@sanduta.art', 'admin123');
  const adminResponse = await fetch(`${base}/api/admin/production/${productionJobId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      cookie: adminCookie,
    },
    body: JSON.stringify({ nextStatus: 'IN_PROGRESS' }),
  });

  console.log('ADMIN_PRODUCTION_STATUS', adminResponse.status);
  console.log(await adminResponse.text());

  const viewerCookie = await login('viewer@sanduta.art', 'viewer123');
  const viewerResponse = await fetch(`${base}/api/admin/production/${productionJobId}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      cookie: viewerCookie,
    },
    body: JSON.stringify({ nextStatus: 'COMPLETED' }),
  });

  console.log('VIEWER_PRODUCTION_STATUS', viewerResponse.status);
  console.log(await viewerResponse.text());

  const { prisma } = await import('../src/lib/prisma');
  let supplier = await prisma.supplier.findFirst({ where: { name: 'Live PO Verifier' } });
  if (!supplier) {
    supplier = await prisma.supplier.create({
      data: {
        name: 'Live PO Verifier',
        defaultCurrency: 'MDL',
      },
    });
  }

  let material = await prisma.material.findFirst({ where: { name: 'Live PO Verifier Material' } });
  if (!material) {
    const category = await prisma.materialCategory.create({
      data: {
        name: 'Live PO Verifier Category',
      },
    });
    material = await prisma.material.create({
      data: {
        name: 'Live PO Verifier Material',
        materialType: 'CONSUMABIL',
        unit: 'unit',
        stock: 0,
        wastePercent: 0,
        purchasePrice: 10,
        salePrice: 12,
        salePriceMode: 'amount',
        categoryId: category.id,
      },
    });
  }

  const purchaseOrder = await prisma.purchaseOrder.create({
    data: {
      supplierId: supplier.id,
      status: 'SENT',
      currency: 'MDL',
      totalCost: '0.00',
      lines: {
        create: [{ materialId: material.id, quantity: 10, unit: 'unit', unitCost: '10.00', lineTotal: '100.00' }],
      },
    },
    select: { id: true },
  });

  const purchaseOrderId = purchaseOrder.id;

  const adminPoResponse = await fetch(`${base}/api/purchase-orders/${purchaseOrderId}/receive`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      cookie: adminCookie,
    },
    body: JSON.stringify({ receivedQuantities: [{ materialId: material.id, quantity: 10 }] }),
  });

  console.log('ADMIN_PO_RECEIVE_STATUS', adminPoResponse.status);
  console.log(await adminPoResponse.text());

  const viewerPoResponse = await fetch(`${base}/api/purchase-orders/${purchaseOrderId}/receive`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      cookie: viewerCookie,
    },
    body: JSON.stringify({ receivedQuantities: [{ materialId: material.id, quantity: 10 }] }),
  });

  console.log('VIEWER_PO_RECEIVE_STATUS', viewerPoResponse.status);
  console.log(await viewerPoResponse.text());
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
