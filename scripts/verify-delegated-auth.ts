import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { buildDelegatedIdentityHeaders } from '@/lib/backend-delegated-auth';
import { getTestDatabaseConfig } from '@/test/test-db';
import { createIntegrationPrismaClient } from '@/test/integration-prisma';

const nextPort = 3127;
const backendPort = 4100;
const backendHost = '127.0.0.1';
const nextBaseUrl = `http://${backendHost}:${nextPort}`;
const backendBaseUrl = `http://${backendHost}:${backendPort}`;
const delegatedSecret = 'local-dev-secret-32-chars-abc';
process.env.NESTJS_BACKEND_SHARED_SECRET = delegatedSecret;
process.env.BACKEND_SHARED_SECRET = delegatedSecret;
const nextCliEntry = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');

type ChildLogCapture = {
  label: string;
  stdout: string[];
  stderr: string[];
};

function appendCapped(target: string[], value: string, maxLines = 120): void {
  const lines = value.split(/\r?\n/).filter((line) => line.trim().length > 0);
  target.push(...lines);
  if (target.length > maxLines) {
    target.splice(0, target.length - maxLines);
  }
}

function captureChildLogs(
  label: string,
  child: { stdout?: NodeJS.ReadableStream | null; stderr?: NodeJS.ReadableStream | null },
): ChildLogCapture {
  const capture: ChildLogCapture = { label, stdout: [], stderr: [] };

  child.stdout?.on('data', (chunk: Buffer | string) => {
    appendCapped(capture.stdout, String(chunk));
  });

  child.stderr?.on('data', (chunk: Buffer | string) => {
    appendCapped(capture.stderr, String(chunk));
  });

  return capture;
}

function buildChildFailureDetails(capture?: ChildLogCapture): string {
  if (!capture) {
    return '';
  }

  const stderr = capture.stderr.length > 0 ? capture.stderr.join('\n') : '(empty)';
  const stdout = capture.stdout.length > 0 ? capture.stdout.join('\n') : '(empty)';
  return `\n[${capture.label}] stderr:\n${stderr}\n[${capture.label}] stdout:\n${stdout}`;
}

function assertValidNextAuthUrl(url: string): void {
  if (!url || !url.trim()) {
    throw new Error('NEXTAUTH_URL is missing.');
  }

  if (url.includes('\\')) {
    throw new Error(`NEXTAUTH_URL contains invalid escape characters: ${url}`);
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`NEXTAUTH_URL is invalid: ${url}`);
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`NEXTAUTH_URL must use http or https: ${url}`);
  }
}

async function assertPortAvailable(port: number, host: string, label: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const server = net.createServer();

    server.once('error', (error: NodeJS.ErrnoException) => {
      reject(new Error(`${label} port ${host}:${port} is not available (${error.code ?? 'UNKNOWN'}).`));
    });

    server.once('listening', () => {
      server.close((closeError) => {
        if (closeError) {
          reject(closeError);
          return;
        }
        resolve();
      });
    });

    server.listen(port, host);
  });
}

function spawnNextDevServer(env: NodeJS.ProcessEnv) {
  return spawn(process.execPath, [nextCliEntry, 'dev', '-p', String(nextPort)], {
    cwd: process.cwd(),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function assertTestDatabase(): void {
  const rawDb = process.env.TEST_DATABASE_URL;
  if (!rawDb) {
    throw new Error('TEST_DATABASE_URL is required for delegated auth verification.');
  }

  const cfg = getTestDatabaseConfig(rawDb);
  if (cfg.host !== '127.0.0.1' || cfg.port !== '5434' || cfg.databaseName !== 'sanduta_test') {
    throw new Error(`Unsafe test database: ${cfg.host}:${cfg.port}/${cfg.databaseName}. Use 127.0.0.1:5434/sanduta_test.`);
  }

  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) {
    throw new Error('DATABASE_URL must remain unset for isolated verification; fallback to the application database is forbidden.');
  }
}

function getPilotProcessIds(): number[] {
  if (process.platform !== 'win32') {
    return [];
  }

  const command = [
    'Get-CimInstance Win32_Process |',
    "Where-Object { $_.Name -eq 'node.exe' -and (",
    "  $_.CommandLine -match 'next/dist/server/lib/start-server\\.js' -or",
    "  $_.CommandLine -match 'next/dist/bin/next' -or",
    "  $_.CommandLine -match 'scripts/register-dist-alias\\.js.*backend/dist/backend/src/main\\.js'",
    ') } |',
    'Select-Object -ExpandProperty ProcessId',
  ].join(' ');

  const result = spawnSync('powershell', ['-NoProfile', '-Command', command], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  if (result.status !== 0) {
    return [];
  }

  return (result.stdout ?? '')
    .split(/\r?\n/)
    .map((value) => Number.parseInt(value.trim(), 10))
    .filter((value) => Number.isFinite(value));
}

function cleanupPilotProcesses(): void {
  const pids = getPilotProcessIds();
  if (pids.length === 0) {
    return;
  }

  const result = spawnSync('taskkill', ['/PID', pids.join(','), '/T', '/F'], {
    stdio: 'ignore',
  });

  if (result.status !== 0) {
    throw new Error(`Failed to stop stale pilot processes: ${pids.join(', ')}`);
  }
}

async function waitForHttp(
  url: string,
  timeoutMs = 30000,
  child?: { exitCode: number | null; pid?: number },
  label?: string,
  capture?: ChildLogCapture,
): Promise<void> {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    if (child && child.exitCode !== null) {
      throw new Error(`Process for ${label ?? url} exited early with code ${child.exitCode}.${buildChildFailureDetails(capture)}`);
    }

    try {
      const response = await fetch(url, { method: 'GET' });
      if (response.ok || response.status < 500) {
        return;
      }
    } catch {
      // retry until the service becomes ready
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Timed out while waiting for ${url} to become ready.`);
}

async function ensureUser(email: string, password: string, role: 'ADMIN' | 'VIEWER' | 'MANAGER' | 'OPERATOR') {
  const client = createIntegrationPrismaClient();

  try {
    const user = await client.prisma.user.findUnique({ where: { email } });
    if (!user) {
      await client.prisma.user.create({
        data: {
          email,
          name: role === 'ADMIN' ? 'Delegated Auth Admin' : 'Delegated Auth Viewer',
          password: await bcrypt.hash(password, 10),
          role,
          active: true,
        },
      });
      return;
    }

    await client.prisma.user.update({
      where: { id: user.id },
      data: { role, active: true },
    });
  } finally {
    await client.close();
  }
}

async function createProductionJobFixture(): Promise<{ id: string; status: string }> {
  const client = createIntegrationPrismaClient();

  try {
    const category = await client.prisma.materialCategory.findFirst({ where: { name: 'Pilot Materials' } })
      ?? await client.prisma.materialCategory.create({
        data: {
          name: 'Pilot Materials',
          description: 'Auto-generated fallback materials for delegated-auth verification.',
          active: true,
        },
      });

    let material = await client.prisma.material.findFirst({ where: { name: 'Pilot Material' } });
    if (!material) {
      material = await client.prisma.material.create({
        data: {
          name: 'Pilot Material',
          sku: 'pilot-material-delegated-auth',
          categoryId: category.id,
          materialType: 'SUPORT_FOI',
          unit: 'sheet',
          consumptionType: 'DIRECT',
          salePriceMode: 'amount',
          wastePercent: 0,
          purchasePrice: 10,
          salePrice: 12,
          active: true,
          stock: 100,
          minStock: 10,
        },
      });
    }

    let printMethod = await client.prisma.printMethod.findFirst({ where: { name: 'Pilot Print Method' } });
    if (!printMethod) {
      printMethod = await client.prisma.printMethod.create({
        data: {
          name: 'Pilot Print Method',
          type: 'Digital',
          colorMode: 'CMYK',
          active: true,
          baseCost: 10,
          costPerM2: 5,
          materialIds: [material.id],
          description: 'Auto-generated fallback print method for delegated-auth verification.',
          compatibleMaterials: { connect: { id: material.id } },
        },
      });
    }

    let machine = await client.prisma.machine.findFirst({ where: { name: 'Pilot Machine' } });
    if (!machine) {
      machine = await client.prisma.machine.create({
        data: {
          name: 'Pilot Machine',
          type: 'Digital Printer',
          equipmentType: 'DIGITAL_COLOR',
          productionMode: 'IN_HOUSE',
          status: 'AVAILABLE',
          costPerHour: 15,
          speed: '1 m²/oră',
          active: true,
          description: 'Auto-generated fallback machine for delegated-auth verification.',
          compatibleMaterialIds: [material.id],
          compatiblePrintMethodIds: [printMethod.id],
        },
      });
    } else {
      const missingPrintMethod = !machine.compatiblePrintMethodIds?.includes(printMethod.id);
      const missingMaterial = !machine.compatibleMaterialIds?.includes(material.id);
      if (missingPrintMethod || missingMaterial) {
        machine = await client.prisma.machine.update({
          where: { id: machine.id },
          data: {
            compatiblePrintMethodIds: Array.from(new Set([...(machine.compatiblePrintMethodIds ?? []), printMethod.id])),
            compatibleMaterialIds: Array.from(new Set([...(machine.compatibleMaterialIds ?? []), material.id])),
          },
        });
      }
    }

    const existing = await client.prisma.order.findFirst({
      select: { id: true },
      orderBy: { createdAt: 'desc' },
    });

    if (!existing) {
      const createdOrder = await client.prisma.order.create({
        data: {
          customerName: 'Delegated Auth Customer',
          customerEmail: 'delegated-auth-customer@example.com',
          customerPhone: '123456789',
          totalPrice: 100,
          currency: 'MDL',
          status: 'PENDING',
          paymentStatus: 'PENDING',
        },
        select: { id: true },
      });

      const job = await client.prisma.productionJob.create({
        data: {
          orderId: createdOrder.id,
          name: `delegated-auth-job-${Date.now()}`,
          status: 'PENDING',
          priority: 'NORMAL',
        },
        select: { id: true, status: true },
      });

      return { id: job.id, status: job.status };
    }

    const job = await client.prisma.productionJob.findFirst({
      where: {
        orderId: existing.id,
        status: 'PENDING',
        machineId: machine.id,
        printMethodId: printMethod.id,
        materialId: material.id,
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true },
    });

    if (job) {
      return { id: job.id, status: job.status };
    }

    const created = await client.prisma.productionJob.create({
      data: {
        orderId: existing.id,
        name: `delegated-auth-job-${Date.now()}`,
        status: 'PENDING',
        priority: 'NORMAL',
        machineId: machine.id,
        printMethodId: printMethod.id,
        materialId: material.id,
      },
      select: { id: true, status: true },
    });

    return { id: created.id, status: created.status };
  } finally {
    await client.close();
  }
}

async function createPurchaseOrderFixture(): Promise<{ purchaseOrderId: string; materialId: string }> {
  const client = createIntegrationPrismaClient();

  try {
    const category = await client.prisma.materialCategory.create({
      data: {
        name: `delegated-auth-category-${Date.now()}`,
      },
    });

    const material = await client.prisma.material.create({
      data: {
        name: `delegated-auth-material-${Date.now()}`,
        categoryId: category.id,
        materialType: 'CONSUMABIL',
        unit: 'pcs',
        stock: 0,
        wastePercent: 0,
        purchasePrice: 10,
        salePrice: 12,
        salePriceMode: 'amount',
      },
    });

    const supplier = await client.prisma.supplier.create({
      data: {
        name: `delegated-auth-supplier-${Date.now()}`,
        defaultCurrency: 'MDL',
      },
    });

    const purchaseOrder = await client.prisma.purchaseOrder.create({
      data: {
        supplierId: supplier.id,
        status: 'SENT',
        currency: 'MDL',
        totalCost: '0.00',
        lines: {
          create: [
            {
              materialId: material.id,
              quantity: 20,
              unit: 'pcs',
              unitCost: '10.00',
              lineTotal: '200.00',
            },
          ],
        },
      },
    });

    return { purchaseOrderId: purchaseOrder.id, materialId: material.id };
  } finally {
    await client.close();
  }
}

async function loginWithCredentials(email: string, password: string): Promise<{ cookieHeader: string }> {
  const csrfRes = await fetch(`${nextBaseUrl}/api/auth/csrf`);
  const csrfBody = (await csrfRes.json()) as { csrfToken?: string };
  const csrfToken = csrfBody.csrfToken;

  if (!csrfToken) {
    throw new Error('Could not obtain a NextAuth CSRF token for delegated-auth login.');
  }

  const setCookieHeader = csrfRes.headers.get('set-cookie') ?? '';
  const formBody = new URLSearchParams({
    csrfToken,
    email,
    password,
    redirect: 'false',
  });

  const response = await fetch(`${nextBaseUrl}/api/auth/callback/credentials`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
      cookie: setCookieHeader,
      'x-forwarded-proto': 'http',
      'x-forwarded-host': '127.0.0.1:3127',
      'x-requested-with': 'XMLHttpRequest',
    },
    body: formBody.toString(),
    redirect: 'manual',
  });

  const responseCookies = response.headers.getSetCookie?.() ?? [];
  const cookieHeader = responseCookies.map((cookie) => cookie.split(';')[0]).join('; ');

  if (!cookieHeader) {
    throw new Error('The delegated-auth login did not include a valid NextAuth session cookie.');
  }

  return { cookieHeader };
}

async function requestJson(url: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
  const response = await fetch(url, init);
  const text = await response.text();
  let body: unknown = {};

  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = text;
  }

  return { status: response.status, body };
}

async function main() {
  assertTestDatabase();
  cleanupPilotProcesses();
  await assertPortAvailable(backendPort, backendHost, 'Backend');
  await assertPortAvailable(nextPort, backendHost, 'Next.js');
  assertValidNextAuthUrl(nextBaseUrl);

  const adminEmail = 'admin@sanduta.art';
  const adminPassword = 'admin123';
  const viewerEmail = 'viewer@sanduta.art';
  const viewerPassword = 'viewer123';

  await ensureUser(adminEmail, adminPassword, 'ADMIN');
  await ensureUser(viewerEmail, viewerPassword, 'VIEWER');

  const backendEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'development',
    BACKEND_HOST: backendHost,
    BACKEND_PORT: String(backendPort),
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
    NESTJS_BACKEND_SHARED_SECRET: delegatedSecret,
    BACKEND_SHARED_SECRET: delegatedSecret,
    NEXTAUTH_SECRET: delegatedSecret,
    PRODUCTION_LIFECYCLE_BACKEND_TOKEN: delegatedSecret,
    PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN: delegatedSecret,
    PRODUCTION_LIFECYCLE_BACKEND_DELEGATION: 'true',
    PRODUCTION_LIFECYCLE_BACKEND_BASE_URL: backendBaseUrl,
    PURCHASE_ORDER_RECEIVING_BACKEND_DELEGATION: 'true',
    PURCHASE_ORDER_RECEIVING_BACKEND_BASE_URL: backendBaseUrl,
  };

  const backendProcess = spawn(process.execPath, ['-r', './scripts/register-dist-alias.js', 'backend/dist/backend/src/main.js'], {
    cwd: process.cwd(),
    env: backendEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const backendLogs = captureChildLogs('backend', backendProcess);

  const nextProcess = spawnNextDevServer({
    ...backendEnv,
    NEXTAUTH_URL: nextBaseUrl,
    NEXTAUTH_SECRET: delegatedSecret,
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
    NESTJS_BACKEND_SHARED_SECRET: delegatedSecret,
    BACKEND_SHARED_SECRET: delegatedSecret,
    PRODUCTION_LIFECYCLE_BACKEND_TOKEN: delegatedSecret,
    PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN: delegatedSecret,
    PRODUCTION_LIFECYCLE_BACKEND_DELEGATION: 'true',
    PRODUCTION_LIFECYCLE_BACKEND_BASE_URL: backendBaseUrl,
    PURCHASE_ORDER_RECEIVING_BACKEND_DELEGATION: 'true',
    PURCHASE_ORDER_RECEIVING_BACKEND_BASE_URL: backendBaseUrl,
  });
  const nextLogs = captureChildLogs('next', nextProcess);

  try {
    await waitForHttp(`${backendBaseUrl}/health`, 45000, backendProcess, 'backend-health', backendLogs);
    await waitForHttp(`${nextBaseUrl}/api/auth/csrf`, 60000, nextProcess, 'next-auth-csrf', nextLogs);

    const adminSession = await loginWithCredentials(adminEmail, adminPassword);
    const viewerSession = await loginWithCredentials(viewerEmail, viewerPassword);

    const productionFixture = await createProductionJobFixture();
    const beforeProductionStatus = await (async () => {
      const client = createIntegrationPrismaClient();
      try {
        const job = await client.prisma.productionJob.findUnique({ where: { id: productionFixture.id }, select: { status: true } });
        return job?.status ?? 'UNKNOWN';
      } finally {
        await client.close();
      }
    })();

    const productionPatch = await requestJson(`${nextBaseUrl}/api/admin/production/${productionFixture.id}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        cookie: adminSession.cookieHeader,
        accept: 'application/json',
      },
      body: JSON.stringify({ status: 'IN_PROGRESS' }),
    });

    if (productionPatch.status !== 200) {
      throw new Error(`Authorized production transition failed: ${JSON.stringify(productionPatch.body)}`);
    }

    const productionStatusAfter = await (async () => {
      const client = createIntegrationPrismaClient();
      try {
        const job = await client.prisma.productionJob.findUnique({ where: { id: productionFixture.id }, select: { status: true } });
        return job?.status ?? 'UNKNOWN';
      } finally {
        await client.close();
      }
    })();

    if (productionStatusAfter !== 'IN_PROGRESS') {
      throw new Error(`Production status did not change to IN_PROGRESS; before=${beforeProductionStatus}, after=${productionStatusAfter}`);
    }

    const viewerPatch = await requestJson(`${nextBaseUrl}/api/admin/production/${productionFixture.id}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        cookie: viewerSession.cookieHeader,
        accept: 'application/json',
      },
      body: JSON.stringify({ status: 'COMPLETED' }),
    });

    if (viewerPatch.status !== 403) {
      throw new Error(`Viewer should be rejected for production transition but received ${viewerPatch.status}: ${JSON.stringify(viewerPatch.body)}`);
    }

    const productionStatusAfterViewerDenied = await (async () => {
      const client = createIntegrationPrismaClient();
      try {
        const job = await client.prisma.productionJob.findUnique({ where: { id: productionFixture.id }, select: { status: true } });
        return job?.status ?? 'UNKNOWN';
      } finally {
        await client.close();
      }
    })();

    if (productionStatusAfterViewerDenied !== 'IN_PROGRESS') {
      throw new Error(`Denied viewer production request mutated job status: expected=IN_PROGRESS, actual=${productionStatusAfterViewerDenied}`);
    }

    const purchaseFixture = await createPurchaseOrderFixture();
    const beforeInventory = await (async () => {
      const client = createIntegrationPrismaClient();
      try {
        const item = await client.prisma.inventoryItem.findUnique({ where: { materialId: purchaseFixture.materialId }, select: { quantity: true } });
        return item?.quantity ?? 0;
      } finally {
        await client.close();
      }
    })();

    const beforePoStatus = await (async () => {
      const client = createIntegrationPrismaClient();
      try {
        const po = await client.prisma.purchaseOrder.findUnique({ where: { id: purchaseFixture.purchaseOrderId }, select: { status: true } });
        return po?.status ?? 'UNKNOWN';
      } finally {
        await client.close();
      }
    })();

    const beforeDeniedStockMovementCount = await (async () => {
      const client = createIntegrationPrismaClient();
      try {
        return await client.prisma.stockMovement.count({
          where: {
            referenceType: 'purchase_order',
            referenceId: purchaseFixture.purchaseOrderId,
          },
        });
      } finally {
        await client.close();
      }
    })();

    const viewerReceive = await requestJson(`${nextBaseUrl}/api/purchase-orders/${purchaseFixture.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: viewerSession.cookieHeader,
        accept: 'application/json',
      },
      body: JSON.stringify({
        receivedQuantities: [{ materialId: purchaseFixture.materialId, quantity: 2, unit: 'pcs' }],
      }),
    });

    if (viewerReceive.status !== 403) {
      throw new Error(`Viewer should be rejected for purchase receiving but received ${viewerReceive.status}: ${JSON.stringify(viewerReceive.body)}`);
    }

    const afterViewerDeniedPoState = await (async () => {
      const client = createIntegrationPrismaClient();
      try {
        const po = await client.prisma.purchaseOrder.findUnique({ where: { id: purchaseFixture.purchaseOrderId }, select: { status: true } });
        const item = await client.prisma.inventoryItem.findUnique({ where: { materialId: purchaseFixture.materialId }, select: { quantity: true } });
        const movementCount = await client.prisma.stockMovement.count({
          where: {
            referenceType: 'purchase_order',
            referenceId: purchaseFixture.purchaseOrderId,
          },
        });
        return {
          status: po?.status ?? 'UNKNOWN',
          inventory: item?.quantity ?? 0,
          movementCount,
        };
      } finally {
        await client.close();
      }
    })();

    if (afterViewerDeniedPoState.status !== beforePoStatus) {
      throw new Error(`Denied viewer purchase receiving mutated PO status: before=${beforePoStatus}, after=${afterViewerDeniedPoState.status}`);
    }

    if (afterViewerDeniedPoState.inventory !== beforeInventory) {
      throw new Error(`Denied viewer purchase receiving mutated inventory: before=${beforeInventory}, after=${afterViewerDeniedPoState.inventory}`);
    }

    if (afterViewerDeniedPoState.movementCount !== beforeDeniedStockMovementCount) {
      throw new Error(`Denied viewer purchase receiving mutated stock ledger count: before=${beforeDeniedStockMovementCount}, after=${afterViewerDeniedPoState.movementCount}`);
    }

    const purchaseReceive = await requestJson(`${nextBaseUrl}/api/purchase-orders/${purchaseFixture.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: adminSession.cookieHeader,
        accept: 'application/json',
      },
      body: JSON.stringify({
        receivedQuantities: [{ materialId: purchaseFixture.materialId, quantity: 5, unit: 'pcs' }],
      }),
    });

    if (purchaseReceive.status !== 200) {
      throw new Error(`Authorized purchase receiving failed: ${JSON.stringify(purchaseReceive.body)}`);
    }

    const afterInventory = await (async () => {
      const client = createIntegrationPrismaClient();
      try {
        const item = await client.prisma.inventoryItem.findUnique({ where: { materialId: purchaseFixture.materialId }, select: { quantity: true } });
        return item?.quantity ?? 0;
      } finally {
        await client.close();
      }
    })();

    if (afterInventory <= beforeInventory) {
      throw new Error(`Inventory did not increase after authorized receipt: before=${beforeInventory}, after=${afterInventory}`);
    }

    const movementCountAfterAuthorizedReceive = await (async () => {
      const client = createIntegrationPrismaClient();
      try {
        return await client.prisma.stockMovement.count({
          where: {
            referenceType: 'purchase_order',
            referenceId: purchaseFixture.purchaseOrderId,
          },
        });
      } finally {
        await client.close();
      }
    })();

    const replayReceive = await requestJson(`${nextBaseUrl}/api/purchase-orders/${purchaseFixture.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: adminSession.cookieHeader,
        accept: 'application/json',
      },
      body: JSON.stringify({
        receivedQuantities: [{ materialId: purchaseFixture.materialId, quantity: 5, unit: 'pcs' }],
      }),
    });

    const replayBody = replayReceive.body as { ok?: boolean } | null;
    if (replayReceive.status !== 200 || replayBody?.ok !== true) {
      throw new Error(
        `Replayed receiving request should return idempotent success (200, ok=true) but got status=${replayReceive.status}: ${JSON.stringify(replayReceive.body)}`,
      );
    }

    const replayState = await (async () => {
      const client = createIntegrationPrismaClient();
      try {
        const item = await client.prisma.inventoryItem.findUnique({ where: { materialId: purchaseFixture.materialId }, select: { quantity: true } });
        const movementCount = await client.prisma.stockMovement.count({
          where: {
            referenceType: 'purchase_order',
            referenceId: purchaseFixture.purchaseOrderId,
          },
        });
        return {
          inventory: item?.quantity ?? 0,
          movementCount,
        };
      } finally {
        await client.close();
      }
    })();

    if (replayState.inventory !== afterInventory) {
      throw new Error(`Replay changed inventory unexpectedly: beforeReplay=${afterInventory}, afterReplay=${replayState.inventory}`);
    }

    if (replayState.movementCount !== movementCountAfterAuthorizedReceive) {
      throw new Error(`Replay changed stock movement count unexpectedly: beforeReplay=${movementCountAfterAuthorizedReceive}, afterReplay=${replayState.movementCount}`);
    }

    const staleRoleUser = await (async () => {
      const client = createIntegrationPrismaClient();
      try {
        return await client.prisma.user.findUnique({ where: { email: adminEmail }, select: { id: true, email: true, role: true } });
      } finally {
        await client.close();
      }
    })();

    if (!staleRoleUser) {
      throw new Error('Admin user was not found for stale-role verification.');
    }

    const client = createIntegrationPrismaClient();
    try {
      await client.prisma.user.update({
        where: { id: staleRoleUser.id },
        data: { role: 'VIEWER' },
      });
    } finally {
      await client.close();
    }

    const staleHeaders = buildDelegatedIdentityHeaders({
      userId: staleRoleUser.id,
      email: staleRoleUser.email,
      role: 'ADMIN',
      scope: 'production-lifecycle',
      audience: 'sanduta-art-backend',
    });

    const staleResponse = await requestJson(`${backendBaseUrl}/dev/production-jobs/${productionFixture.id}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...staleHeaders,
        'x-forwarded-for': '127.0.0.1',
      },
      body: JSON.stringify({ nextStatus: 'COMPLETED' }),
    });

    if (staleResponse.status !== 403) {
      throw new Error(`Stale delegated role must be rejected but received ${staleResponse.status}: ${JSON.stringify(staleResponse.body)}`);
    }

    const clientRestore = createIntegrationPrismaClient();
    try {
      await clientRestore.prisma.user.update({
        where: { id: staleRoleUser.id },
        data: { role: 'ADMIN' },
      });
    } finally {
      await clientRestore.close();
    }

    const goodHeaders = buildDelegatedIdentityHeaders({
      userId: staleRoleUser.id,
      email: staleRoleUser.email,
      role: 'ADMIN',
      scope: 'production-lifecycle',
      audience: 'sanduta-art-backend',
    });

    const invalidSignatureResponse = await requestJson(`${backendBaseUrl}/dev/production-jobs/${productionFixture.id}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...goodHeaders,
        'x-sanduta-delegated-signature': 'deadbeef',
        'x-forwarded-for': '127.0.0.1',
      },
      body: JSON.stringify({ nextStatus: 'COMPLETED' }),
    });

    if (invalidSignatureResponse.status !== 401) {
      throw new Error(`Forged signature should be rejected but received ${invalidSignatureResponse.status}: ${JSON.stringify(invalidSignatureResponse.body)}`);
    }

    const expiredHeaders = buildDelegatedIdentityHeaders({
      userId: staleRoleUser.id,
      email: staleRoleUser.email,
      role: 'ADMIN',
      scope: 'purchase-receiving',
      audience: 'sanduta-art-backend',
      issuedAt: Date.now() - 120_000,
    });

    const expiredResponse = await requestJson(`${backendBaseUrl}/dev/purchase-orders/${purchaseFixture.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...expiredHeaders,
        'x-forwarded-for': '127.0.0.1',
      },
      body: JSON.stringify({ receivedQuantities: [{ materialId: purchaseFixture.materialId, quantity: 1, unit: 'pcs' }] }),
    });

    if (expiredResponse.status !== 401) {
      throw new Error(`Expired delegated identity should be rejected but received ${expiredResponse.status}: ${JSON.stringify(expiredResponse.body)}`);
    }

    const wrongScopeHeaders = buildDelegatedIdentityHeaders({
      userId: staleRoleUser.id,
      email: staleRoleUser.email,
      role: 'ADMIN',
      scope: 'purchase-receiving',
      audience: 'sanduta-art-backend',
    });

    const wrongScopeResponse = await requestJson(`${backendBaseUrl}/dev/production-jobs/${productionFixture.id}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...wrongScopeHeaders,
        'x-forwarded-for': '127.0.0.1',
      },
      body: JSON.stringify({ nextStatus: 'COMPLETED' }),
    });

    if (wrongScopeResponse.status !== 401) {
      throw new Error(`Scope mismatch should be rejected but received ${wrongScopeResponse.status}: ${JSON.stringify(wrongScopeResponse.body)}`);
    }

    const reverseWrongScopeHeaders = buildDelegatedIdentityHeaders({
      userId: staleRoleUser.id,
      email: staleRoleUser.email,
      role: 'ADMIN',
      scope: 'production-lifecycle',
      audience: 'sanduta-art-backend',
    });

    const reverseWrongScopeResponse = await requestJson(`${backendBaseUrl}/dev/purchase-orders/${purchaseFixture.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...reverseWrongScopeHeaders,
        'x-forwarded-for': '127.0.0.1',
      },
      body: JSON.stringify({ receivedQuantities: [{ materialId: purchaseFixture.materialId, quantity: 1, unit: 'pcs' }] }),
    });

    if (reverseWrongScopeResponse.status !== 401) {
      throw new Error(`Reverse scope mismatch should be rejected but received ${reverseWrongScopeResponse.status}: ${JSON.stringify(reverseWrongScopeResponse.body)}`);
    }

    const wrongAudienceHeaders = buildDelegatedIdentityHeaders({
      userId: staleRoleUser.id,
      email: staleRoleUser.email,
      role: 'ADMIN',
      scope: 'production-lifecycle',
      audience: 'not-sanduta-art-backend',
    });

    const wrongAudienceResponse = await requestJson(`${backendBaseUrl}/dev/production-jobs/${productionFixture.id}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...wrongAudienceHeaders,
        'x-forwarded-for': '127.0.0.1',
      },
      body: JSON.stringify({ nextStatus: 'COMPLETED' }),
    });

    if (wrongAudienceResponse.status !== 401) {
      throw new Error(`Invalid audience should be rejected but received ${wrongAudienceResponse.status}: ${JSON.stringify(wrongAudienceResponse.body)}`);
    }

    const missingDelegationResponse = await requestJson(`${backendBaseUrl}/dev/production-jobs/${productionFixture.id}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '127.0.0.1',
      },
      body: JSON.stringify({ nextStatus: 'COMPLETED' }),
    });

    if (missingDelegationResponse.status !== 401) {
      throw new Error(`Missing delegated identity should be rejected but received ${missingDelegationResponse.status}: ${JSON.stringify(missingDelegationResponse.body)}`);
    }

    console.log('Delegated auth verification passed: valid session -> delegated backend accepted, viewer blocked, stale DB role blocked, forged/expired/scope-mismatch requests rejected.');
  } finally {
    if (nextProcess.exitCode === null) {
      nextProcess.kill('SIGTERM');
    }

    if (backendProcess.exitCode === null) {
      backendProcess.kill('SIGTERM');
    }
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
});
