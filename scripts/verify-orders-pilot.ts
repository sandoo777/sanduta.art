import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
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

type PilotUser = {
  id: string;
  email: string;
  password: string;
};

type FixtureRecord = {
  categoryId: string;
  productId: string;
  orderId: string;
  orderItemId: string;
  productionJobId: string;
};

type OrderStateSnapshot = {
  status: string;
  paymentStatus: string;
  totalPrice: number;
  itemCount: number;
  itemTotal: number;
  productionJobCount: number;
  productionJobStatuses: string[];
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
    throw new Error('TEST_DATABASE_URL is required for Orders pilot verification.');
  }

  const cfg = getTestDatabaseConfig(rawDb);
  if (cfg.host !== '127.0.0.1' || cfg.port !== '5434' || cfg.databaseName !== 'sanduta_test') {
    throw new Error(`Unsafe test database: ${cfg.host}:${cfg.port}/${cfg.databaseName}. Use 127.0.0.1:5434/sanduta_test.`);
  }

  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) {
    throw new Error('DATABASE_URL must remain unset for isolated verification; fallback to application database is forbidden.');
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
      // retry until ready
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Timed out while waiting for ${url} to become ready.`);
}

async function loginWithCredentials(email: string, password: string): Promise<{ cookieHeader: string }> {
  const csrfRes = await fetch(`${nextBaseUrl}/api/auth/csrf`);
  const csrfBody = (await csrfRes.json()) as { csrfToken?: string };
  const csrfToken = csrfBody.csrfToken;

  if (!csrfToken) {
    throw new Error('Could not obtain a NextAuth CSRF token for Orders pilot login.');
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
    throw new Error('Orders pilot login did not include a valid NextAuth session cookie.');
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

async function createPilotUser(role: 'ADMIN' | 'VIEWER', runId: string): Promise<PilotUser> {
  const email = `${role.toLowerCase()}-orders-pilot-${runId}@example.test`;
  const password = `${role.toLowerCase()}-pilot-123`;
  const client = createIntegrationPrismaClient();

  try {
    const existing = await client.prisma.user.findUnique({ where: { email } });
    if (existing) {
      await client.prisma.user.update({ where: { id: existing.id }, data: { role, active: true } });
      return { id: existing.id, email, password };
    }

    const created = await client.prisma.user.create({
      data: {
        email,
        name: `Orders Pilot ${role}`,
        password: await bcrypt.hash(password, 10),
        role,
        active: true,
      },
      select: { id: true },
    });

    return { id: created.id, email, password };
  } finally {
    await client.close();
  }
}

async function createFixture(runId: string, suffix: string): Promise<FixtureRecord> {
  const client = createIntegrationPrismaClient();

  try {
    const category = await client.prisma.category.create({
      data: {
        name: `orders-pilot-category-${runId}-${suffix}`,
        slug: `orders-pilot-category-${runId}-${suffix}`,
      },
      select: { id: true },
    });

    const product = await client.prisma.product.create({
      data: {
        name: `Orders Pilot Product ${runId}-${suffix}`,
        slug: `orders-pilot-product-${runId}-${suffix}`,
        categoryId: category.id,
        price: '25.00',
      },
      select: { id: true },
    });

    const order = await client.prisma.order.create({
      data: {
        customerName: `Orders Pilot Customer ${runId}-${suffix}`,
        customerEmail: `orders-pilot-customer-${runId}-${suffix}@example.test`,
        status: 'PENDING',
        paymentStatus: 'PAID',
        totalPrice: '50.00',
      },
      select: { id: true },
    });

    const orderItem = await client.prisma.orderItem.create({
      data: {
        orderId: order.id,
        productId: product.id,
        quantity: 2,
        unitPrice: '25.00',
        lineTotal: '50.00',
      },
      select: { id: true },
    });

    const productionJob = await client.prisma.productionJob.create({
      data: {
        orderId: order.id,
        name: `orders-pilot-job-${runId}-${suffix}`,
        status: 'PENDING',
        quantity: '1',
      },
      select: { id: true },
    });

    return {
      categoryId: category.id,
      productId: product.id,
      orderId: order.id,
      orderItemId: orderItem.id,
      productionJobId: productionJob.id,
    };
  } finally {
    await client.close();
  }
}

async function getOrderSnapshot(orderId: string): Promise<OrderStateSnapshot | null> {
  const client = createIntegrationPrismaClient();

  try {
    const order = await client.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        orderItems: {
          select: {
            lineTotal: true,
          },
        },
        productionJobs: {
          select: {
            status: true,
          },
        },
      },
    });

    if (!order) {
      return null;
    }

    return {
      status: order.status,
      paymentStatus: order.paymentStatus,
      totalPrice: Number(order.totalPrice ?? 0),
      itemCount: order.orderItems.length,
      itemTotal: order.orderItems.reduce((sum, item) => sum + Number(item.lineTotal ?? 0), 0),
      productionJobCount: order.productionJobs.length,
      productionJobStatuses: order.productionJobs.map((job) => job.status),
    };
  } finally {
    await client.close();
  }
}

function assertPricingAndItemsUnchanged(before: OrderStateSnapshot, after: OrderStateSnapshot, label: string): void {
  if (
    after.totalPrice !== before.totalPrice ||
    after.itemCount !== before.itemCount ||
    after.itemTotal !== before.itemTotal
  ) {
    throw new Error(`${label}: order pricing or items changed unexpectedly.`);
  }
}

function assertProductionUnchanged(before: OrderStateSnapshot, after: OrderStateSnapshot, label: string): void {
  if (after.productionJobCount !== before.productionJobCount) {
    throw new Error(`${label}: production job count changed unexpectedly.`);
  }

  const beforeStatuses = before.productionJobStatuses.join(',');
  const afterStatuses = after.productionJobStatuses.join(',');
  if (beforeStatuses !== afterStatuses) {
    throw new Error(`${label}: production job statuses changed unexpectedly.`);
  }
}

function runVitestNoSkip(files: string[]): void {
  const reportPath = path.join(process.cwd(), '.orders-pilot-vitest-report.json');
  const vitestCli = path.join(process.cwd(), 'node_modules', 'vitest', 'vitest.mjs');

  if (existsSync(reportPath)) {
    unlinkSync(reportPath);
  }

  const run = spawnSync(
    process.execPath,
    [
      vitestCli,
      'run',
      '--reporter=dot',
      '--reporter=json',
      `--outputFile=${reportPath}`,
      ...files,
    ],
    {
      cwd: process.cwd(),
      env: process.env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  if (run.error) {
    throw new Error(`Orders pilot Vitest command failed to start: ${run.error.message}`);
  }

  if (run.status !== 0) {
    const out = [run.stdout ?? '', run.stderr ?? ''].join('\n');
    throw new Error(`Orders pilot Vitest suites failed.\n${out}`);
  }

  if (!existsSync(reportPath)) {
    throw new Error('Orders pilot could not read Vitest JSON report.');
  }

  const report = JSON.parse(readFileSync(reportPath, 'utf8') || '{}') as {
    numSkippedTests?: number;
    numSkippedTestSuites?: number;
  };

  if ((report.numSkippedTests ?? 0) > 0 || (report.numSkippedTestSuites ?? 0) > 0) {
    throw new Error(
      `Orders pilot detected skipped mandatory tests (skippedTests=${report.numSkippedTests ?? 0}, skippedSuites=${report.numSkippedTestSuites ?? 0}).`,
    );
  }
}

async function cleanupFixtures(fixtures: FixtureRecord[], users: PilotUser[]): Promise<void> {
  const client = createIntegrationPrismaClient();

  try {
    const categoryIds = fixtures.map((item) => item.categoryId);
    const productIds = fixtures.map((item) => item.productId);
    const orderIds = fixtures.map((item) => item.orderId);
    const orderItemIds = fixtures.map((item) => item.orderItemId);
    const productionJobIds = fixtures.map((item) => item.productionJobId);

    if (productionJobIds.length > 0) {
      await client.prisma.productionJob.deleteMany({ where: { id: { in: productionJobIds } } });
    }

    if (orderItemIds.length > 0) {
      await client.prisma.orderItem.deleteMany({ where: { id: { in: orderItemIds } } });
    }

    if (orderIds.length > 0) {
      await client.prisma.orderTimeline.deleteMany({ where: { orderId: { in: orderIds } } });
      await client.prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    }

    if (productIds.length > 0) {
      await client.prisma.product.deleteMany({ where: { id: { in: productIds } } });
    }

    if (categoryIds.length > 0) {
      await client.prisma.category.deleteMany({ where: { id: { in: categoryIds } } });
    }

    if (users.length > 0) {
      await client.prisma.user.deleteMany({ where: { id: { in: users.map((item) => item.id) } } });
    }
  } finally {
    await client.close();
  }
}

async function main() {
  assertTestDatabase();
  cleanupPilotProcesses();

  const runId = `${Date.now()}`;
  const fixtures: FixtureRecord[] = [];
  const users: PilotUser[] = [];
  let nextProcess: ReturnType<typeof spawnNextDevServer> | null = null;
  let backendProcess: ReturnType<typeof spawn> | null = null;

  await assertPortAvailable(nextPort, backendHost, 'Next.js');
  await assertPortAvailable(backendPort, backendHost, 'Backend');

  try {
    const adminUser = await createPilotUser('ADMIN', runId);
    const viewerUser = await createPilotUser('VIEWER', runId);
    users.push(adminUser, viewerUser);

    const baseEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'development',
      BACKEND_HOST: backendHost,
      BACKEND_PORT: String(backendPort),
      NEXTAUTH_SECRET: delegatedSecret,
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
      NESTJS_BACKEND_SHARED_SECRET: delegatedSecret,
      BACKEND_SHARED_SECRET: delegatedSecret,
      NEXTAUTH_URL: nextBaseUrl,
      ORDERS_LIFECYCLE_BACKEND_TOKEN: delegatedSecret,
      ORDERS_LIFECYCLE_BACKEND_BASE_URL: backendBaseUrl,
    };

    nextProcess = spawnNextDevServer({
      ...baseEnv,
      ORDERS_LIFECYCLE_BACKEND_DELEGATION: 'false',
    });
    const nextOffLogs = captureChildLogs('next-orders-off', nextProcess);
    await waitForHttp(`${nextBaseUrl}/api/auth/csrf`, 60000, nextProcess, 'next-orders-off-csrf', nextOffLogs);

    const adminOffSession = await loginWithCredentials(adminUser.email, adminUser.password);
    const viewerOffSession = await loginWithCredentials(viewerUser.email, viewerUser.password);

    const offFixture = await createFixture(runId, 'off');
    fixtures.push(offFixture);

    const offBefore = await getOrderSnapshot(offFixture.orderId);
    if (!offBefore) {
      throw new Error('Orders OFF fixture is missing before transition.');
    }

    const offValid = await requestJson(`${nextBaseUrl}/api/admin/orders/${offFixture.orderId}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminOffSession.cookieHeader,
      },
      body: JSON.stringify({ status: 'IN_PREPRODUCTION' }),
    });

    if (offValid.status !== 200) {
      throw new Error(`Orders OFF valid transition failed: status=${offValid.status} body=${JSON.stringify(offValid.body)}`);
    }

    const offAfter = await getOrderSnapshot(offFixture.orderId);
    if (!offAfter) {
      throw new Error('Orders OFF fixture disappeared after valid transition.');
    }

    if (offAfter.status !== 'IN_PREPRODUCTION') {
      throw new Error(`Orders OFF valid transition did not persist status, got ${offAfter.status}.`);
    }

    assertPricingAndItemsUnchanged(offBefore, offAfter, 'Orders OFF valid transition');
    assertProductionUnchanged(offBefore, offAfter, 'Orders OFF valid transition');

    const offDuplicate = await requestJson(`${nextBaseUrl}/api/admin/orders/${offFixture.orderId}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminOffSession.cookieHeader,
      },
      body: JSON.stringify({ status: 'IN_PREPRODUCTION' }),
    });

    if (offDuplicate.status !== 200) {
      throw new Error(`Orders OFF duplicate status request should return 200, got ${offDuplicate.status}.`);
    }

    const offAfterDuplicate = await getOrderSnapshot(offFixture.orderId);
    if (!offAfterDuplicate) {
      throw new Error('Orders OFF fixture disappeared after duplicate status request.');
    }

    assertPricingAndItemsUnchanged(offAfter, offAfterDuplicate, 'Orders OFF duplicate transition');
    assertProductionUnchanged(offAfter, offAfterDuplicate, 'Orders OFF duplicate transition');

    const offInvalid = await requestJson(`${nextBaseUrl}/api/admin/orders/${offFixture.orderId}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminOffSession.cookieHeader,
      },
      body: JSON.stringify({ status: 'DELIVERED' }),
    });

    if (offInvalid.status !== 400) {
      throw new Error(`Orders OFF invalid transition should return 400, got ${offInvalid.status}.`);
    }

    const offAfterInvalid = await getOrderSnapshot(offFixture.orderId);
    if (!offAfterInvalid) {
      throw new Error('Orders OFF fixture disappeared after invalid transition request.');
    }

    if (offAfterInvalid.status !== 'IN_PREPRODUCTION') {
      throw new Error('Orders OFF invalid transition changed persisted status unexpectedly.');
    }

    assertPricingAndItemsUnchanged(offAfterDuplicate, offAfterInvalid, 'Orders OFF invalid transition');
    assertProductionUnchanged(offAfterDuplicate, offAfterInvalid, 'Orders OFF invalid transition');

    const offMissingOrder = await requestJson(`${nextBaseUrl}/api/admin/orders/missing-order-${runId}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminOffSession.cookieHeader,
      },
      body: JSON.stringify({ status: 'IN_PREPRODUCTION' }),
    });

    if (offMissingOrder.status !== 404) {
      throw new Error(`Orders OFF missing order should return 404, got ${offMissingOrder.status}.`);
    }

    const offMissingAuth = await requestJson(`${nextBaseUrl}/api/admin/orders/${offFixture.orderId}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ status: 'IN_PREPRODUCTION' }),
    });

    if (offMissingAuth.status !== 401) {
      throw new Error(`Orders OFF missing auth should return 401, got ${offMissingAuth.status}.`);
    }

    const offViewerAttempt = await requestJson(`${nextBaseUrl}/api/admin/orders/${offFixture.orderId}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: viewerOffSession.cookieHeader,
      },
      body: JSON.stringify({ status: 'IN_DESIGN' }),
    });

    if (offViewerAttempt.status !== 403) {
      throw new Error(`Orders OFF VIEWER should return 403, got ${offViewerAttempt.status}.`);
    }

    const offAfterViewer = await getOrderSnapshot(offFixture.orderId);
    if (!offAfterViewer) {
      throw new Error('Orders OFF fixture disappeared after VIEWER denied request.');
    }

    if (offAfterViewer.status !== 'IN_PREPRODUCTION') {
      throw new Error('Orders OFF VIEWER request changed status unexpectedly.');
    }

    if (nextProcess && !nextProcess.killed) {
      nextProcess.kill('SIGTERM');
    }
    nextProcess = null;

    const backendOnProcess = spawn(process.execPath, ['-r', './scripts/register-dist-alias.js', 'backend/dist/backend/src/main.js'], {
      cwd: process.cwd(),
      env: {
        ...baseEnv,
        PRODUCTION_LIFECYCLE_BACKEND_TOKEN: delegatedSecret,
        PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN: delegatedSecret,
        MATERIALS_CONSUMPTION_BACKEND_TOKEN: delegatedSecret,
        ORDERS_LIFECYCLE_BACKEND_TOKEN: delegatedSecret,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    backendProcess = backendOnProcess;
    const backendLogs = captureChildLogs('orders-backend-on', backendOnProcess);
    await waitForHttp(`${backendBaseUrl}/health`, 45000, backendOnProcess, 'orders-backend-health', backendLogs);

    const nextOnProcess = spawnNextDevServer({
      ...baseEnv,
      ORDERS_LIFECYCLE_BACKEND_DELEGATION: 'true',
      ORDERS_LIFECYCLE_BACKEND_BASE_URL: backendBaseUrl,
      ORDERS_LIFECYCLE_BACKEND_TOKEN: delegatedSecret,
    });
    nextProcess = nextOnProcess;
    const nextOnLogs = captureChildLogs('next-orders-on', nextOnProcess);
    await waitForHttp(`${nextBaseUrl}/api/auth/csrf`, 60000, nextOnProcess, 'next-orders-on-csrf', nextOnLogs);

    const adminOnSession = await loginWithCredentials(adminUser.email, adminUser.password);

    const onFixture = await createFixture(runId, 'on');
    fixtures.push(onFixture);

    const onBefore = await getOrderSnapshot(onFixture.orderId);
    if (!onBefore) {
      throw new Error('Orders ON fixture missing before transition.');
    }

    const onValid = await requestJson(`${nextBaseUrl}/api/admin/orders/${onFixture.orderId}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminOnSession.cookieHeader,
      },
      body: JSON.stringify({ status: 'IN_PREPRODUCTION' }),
    });

    if (onValid.status !== 200) {
      throw new Error(
        `Orders ON delegated transition failed: status=${onValid.status} body=${JSON.stringify(onValid.body)}` +
          `${buildChildFailureDetails(backendLogs)}${buildChildFailureDetails(nextOnLogs)}`,
      );
    }

    const onAfter = await getOrderSnapshot(onFixture.orderId);
    if (!onAfter) {
      throw new Error('Orders ON fixture missing after transition.');
    }

    if (onAfter.status !== 'IN_PREPRODUCTION') {
      throw new Error(`Orders ON delegated transition did not persist status, got ${onAfter.status}.`);
    }

    assertPricingAndItemsUnchanged(onBefore, onAfter, 'Orders ON delegated transition');
    assertProductionUnchanged(onBefore, onAfter, 'Orders ON delegated transition');

    const forgedHeaders = {
      'content-type': 'application/json',
      accept: 'application/json',
      'x-sanduta-backend-token': delegatedSecret,
      'x-sanduta-delegated-user-id': adminUser.id,
      'x-sanduta-delegated-user-email': adminUser.email,
      'x-sanduta-delegated-user-role': 'ADMIN',
      'x-sanduta-delegated-scope': 'orders-lifecycle',
      'x-sanduta-delegated-audience': 'sanduta-art-backend',
      'x-sanduta-delegated-identity': JSON.stringify({
        userId: adminUser.id,
        email: adminUser.email,
        role: 'ADMIN',
        scope: 'orders-lifecycle',
        audience: 'sanduta-art-backend',
        issuedAt: Date.now(),
        nonce: 'forged-nonce',
      }),
      'x-sanduta-delegated-signature': 'forged-signature',
      'x-sanduta-delegated-issued-at': String(Date.now()),
      'x-sanduta-delegated-nonce': 'forged-nonce',
    };

    const forgedAttempt = await requestJson(`${backendBaseUrl}/dev/orders/${onFixture.orderId}/status`, {
      method: 'PATCH',
      headers: forgedHeaders,
      body: JSON.stringify({ status: 'IN_DESIGN' }),
    });

    if (forgedAttempt.status !== 401) {
      throw new Error(`Forged delegated identity should return 401, got ${forgedAttempt.status}.`);
    }

    const viewerDelegatedHeaders = buildDelegatedIdentityHeaders({
      userId: viewerUser.id,
      email: viewerUser.email,
      role: 'VIEWER',
      scope: 'orders-lifecycle',
    });

    const viewerDirectAttempt = await requestJson(`${backendBaseUrl}/dev/orders/${onFixture.orderId}/status`, {
      method: 'PATCH',
      headers: {
        ...viewerDelegatedHeaders,
        'content-type': 'application/json',
        accept: 'application/json',
        'x-forwarded-for': '127.0.0.1',
      },
      body: JSON.stringify({ status: 'IN_DESIGN' }),
    });

    if (viewerDirectAttempt.status !== 403) {
      throw new Error(`Delegated VIEWER should return 403, got ${viewerDirectAttempt.status}.`);
    }

    if (backendProcess && !backendProcess.killed) {
      backendProcess.kill('SIGTERM');
    }
    backendProcess = null;

    const unavailableFixture = await createFixture(runId, 'backend-down');
    fixtures.push(unavailableFixture);

    const unavailableBefore = await getOrderSnapshot(unavailableFixture.orderId);
    if (!unavailableBefore) {
      throw new Error('Orders backend-down fixture missing before request.');
    }

    const backendUnavailable = await requestJson(`${nextBaseUrl}/api/admin/orders/${unavailableFixture.orderId}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminOnSession.cookieHeader,
      },
      body: JSON.stringify({ status: 'IN_PREPRODUCTION' }),
    });

    if (![503, 504].includes(backendUnavailable.status)) {
      throw new Error(`Orders backend unavailable should return 503/504, got ${backendUnavailable.status}.`);
    }

    const unavailableAfter = await getOrderSnapshot(unavailableFixture.orderId);
    if (!unavailableAfter) {
      throw new Error('Orders backend-down fixture missing after request.');
    }

    if (unavailableAfter.status !== unavailableBefore.status) {
      throw new Error('Orders backend unavailable request mutated persisted status.');
    }

    assertPricingAndItemsUnchanged(unavailableBefore, unavailableAfter, 'Orders backend unavailable');
    assertProductionUnchanged(unavailableBefore, unavailableAfter, 'Orders backend unavailable');

    runVitestNoSkip([
      'src/__tests__/order-price-lock.test.ts',
      'src/__tests__/order-status-transition.test.ts',
      'src/__tests__/order-pricing-lock-postgres.test.ts',
      'src/__tests__/order-status-concurrency-postgres.test.ts',
      'src/__tests__/order-status-openapi.test.ts',
      'src/__tests__/admin-order-status-route.test.ts',
    ]);

    console.log('Orders pilot verification passed: OFF/ON delegated flows, auth denials, forged identity rejection, backend-unavailable fail-closed behavior, status persistence, pricing/item immutability, production-side non-mutation, and PostgreSQL concurrency/rollback suites passed without skips.');
  } finally {
    if (nextProcess && !nextProcess.killed) {
      nextProcess.kill('SIGTERM');
    }

    if (backendProcess && !backendProcess.killed) {
      backendProcess.kill('SIGTERM');
    }

    try {
      await cleanupFixtures(fixtures, users);
    } catch (cleanupError) {
      console.error('Orders pilot cleanup warning:', cleanupError);
    }
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
});
