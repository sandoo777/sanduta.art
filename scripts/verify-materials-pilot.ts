import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import bcrypt from 'bcryptjs';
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

type FixtureRecord = {
  materialId: string;
  categoryId: string;
  inventoryItemId: string;
  orderId: string;
  jobId: string;
};

type PilotUser = {
  id: string;
  email: string;
  password: string;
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
    throw new Error('TEST_DATABASE_URL is required for Materials pilot verification.');
  }

  const cfg = getTestDatabaseConfig(rawDb);
  if (cfg.host !== '127.0.0.1' || cfg.port !== '5434' || cfg.databaseName !== 'sanduta_test') {
    throw new Error(`Unsafe test database: ${cfg.host}:${cfg.port}/${cfg.databaseName}. Use 127.0.0.1:5434/sanduta_test.`);
  }

  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) {
    throw new Error('DATABASE_URL must remain unset for isolated verification; fallback to application database is forbidden.');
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
      // retry until service is ready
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
    throw new Error('Could not obtain a NextAuth CSRF token for the Materials pilot login.');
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
    throw new Error('Materials pilot login did not include a valid NextAuth session cookie.');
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

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function createPilotUser(role: 'ADMIN' | 'VIEWER', runId: string): Promise<PilotUser> {
  const email = `${role.toLowerCase()}-materials-pilot-${runId}@example.test`;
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
        name: `Materials Pilot ${role}`,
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
    const category = await client.prisma.materialCategory.create({
      data: {
        name: `materials-pilot-category-${runId}-${suffix}`,
      },
      select: { id: true },
    });

    const material = await client.prisma.material.create({
      data: {
        name: `Materials Pilot Material ${runId}-${suffix}`,
        categoryId: category.id,
        materialType: 'CONSUMABIL',
        unit: 'pcs',
        stock: 10,
        wastePercent: 0,
        purchasePrice: 5,
        salePrice: 8,
        salePriceMode: 'amount',
      },
      select: { id: true },
    });

    const inventoryItem = await client.prisma.inventoryItem.upsert({
      where: { materialId: material.id },
      update: {
        quantity: 10,
        unit: 'pcs',
        costPerUnit: '5.00',
      },
      create: {
        materialId: material.id,
        quantity: 10,
        unit: 'pcs',
        costPerUnit: '5.00',
      },
      select: { id: true },
    });

    const order = await client.prisma.order.create({
      data: {
        customerName: `Materials Pilot Customer ${runId}-${suffix}`,
        customerEmail: `materials-pilot-customer-${runId}-${suffix}@example.test`,
        status: 'PENDING',
        totalPrice: '0.00',
      },
      select: { id: true },
    });

    const job = await client.prisma.productionJob.create({
      data: {
        orderId: order.id,
        name: `materials-pilot-job-${runId}-${suffix}`,
        status: 'PENDING',
        quantity: '1',
      },
      select: { id: true },
    });

    return {
      materialId: material.id,
      categoryId: category.id,
      inventoryItemId: inventoryItem.id,
      orderId: order.id,
      jobId: job.id,
    };
  } finally {
    await client.close();
  }
}

async function getInventoryAndLedger(materialId: string, jobId: string) {
  const client = createIntegrationPrismaClient();

  try {
    const inventory = await client.prisma.inventoryItem.findUnique({ where: { materialId }, select: { quantity: true } });
    const material = await client.prisma.material.findUnique({ where: { id: materialId }, select: { stock: true } });
    const usage = await client.prisma.jobMaterialUsage.findFirst({ where: { jobId, materialId }, select: { id: true } });
    const movementCount = await client.prisma.stockMovement.count({
      where: {
        materialId,
        referenceType: 'production_job',
        referenceId: jobId,
        type: 'PRODUCTION_CONSUMPTION',
      },
    });

    return {
      inventoryQty: Number(inventory?.quantity ?? 0),
      materialStock: Number(material?.stock ?? 0),
      movementCount,
      hasUsage: Boolean(usage),
    };
  } finally {
    await client.close();
  }
}

async function cleanupFixtures(fixtures: FixtureRecord[], users: PilotUser[]) {
  const client = createIntegrationPrismaClient();

  try {
    const materialIds = fixtures.map((item) => item.materialId);
    const categoryIds = fixtures.map((item) => item.categoryId);
    const orderIds = fixtures.map((item) => item.orderId);
    const jobIds = fixtures.map((item) => item.jobId);

    if (jobIds.length > 0) {
      await client.prisma.jobMaterialUsage.deleteMany({ where: { jobId: { in: jobIds } } });
      await client.prisma.stockMovement.deleteMany({ where: { referenceType: 'production_job', referenceId: { in: jobIds } } });
      await client.prisma.productionJob.deleteMany({ where: { id: { in: jobIds } } });
    }

    if (orderIds.length > 0) {
      await client.prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    }

    if (materialIds.length > 0) {
      await client.prisma.inventoryItem.deleteMany({ where: { materialId: { in: materialIds } } });
      await client.prisma.material.deleteMany({ where: { id: { in: materialIds } } });
    }

    if (categoryIds.length > 0) {
      await client.prisma.materialCategory.deleteMany({ where: { id: { in: categoryIds } } });
    }

    if (users.length > 0) {
      await client.prisma.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
    }
  } finally {
    await client.close();
  }
}

function runVitestForIntegrity(): void {
  const run = spawnSync(
      process.execPath,
    [
        path.join(process.cwd(), 'node_modules', 'vitest', 'vitest.mjs'),
      'run',
      'src/__tests__/inventory-concurrency-postgres.test.ts',
      'src/__tests__/inventory-integrity.test.ts',
      '--reporter=dot',
    ],
    {
      cwd: process.cwd(),
      env: process.env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

    if (run.error) {
      throw new Error(`Materials concurrency/rollback verification failed to start: ${run.error.message}`);
    }

  if (run.status !== 0) {
    const out = [run.stdout ?? '', run.stderr ?? ''].join('\n');
    throw new Error(`Materials concurrency/rollback verification failed.\n${out}`);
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
      MATERIALS_CONSUMPTION_BACKEND_TOKEN: delegatedSecret,
      MATERIALS_CONSUMPTION_BACKEND_BASE_URL: backendBaseUrl,
    };

    nextProcess = spawnNextDevServer({
      ...baseEnv,
      MATERIALS_CONSUMPTION_BACKEND_DELEGATION: 'false',
    });
    const nextLogsOff = captureChildLogs('next-off', nextProcess);
    await waitForHttp(`${nextBaseUrl}/api/auth/csrf`, 60000, nextProcess, 'next-off-csrf', nextLogsOff);

    const adminSessionOff = await loginWithCredentials(adminUser.email, adminUser.password);
    const viewerSessionOff = await loginWithCredentials(viewerUser.email, viewerUser.password);

    const offFixture = await createFixture(runId, 'off');
    fixtures.push(offFixture);

    const offBefore = await getInventoryAndLedger(offFixture.materialId, offFixture.jobId);
    const offConsume = await requestJson(`${nextBaseUrl}/api/jobs/${offFixture.jobId}/consume-material`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminSessionOff.cookieHeader,
      },
      body: JSON.stringify({ materialId: offFixture.materialId, width_mm: 100, quantity: 2, unit: 'pcs' }),
    });

    const offBody = asRecord(offConsume.body);
    if (offConsume.status !== 201 || offBody?.ok !== true) {
      throw new Error(`Flag OFF material consumption failed: status=${offConsume.status} body=${JSON.stringify(offConsume.body)}`);
    }

    const offAfter = await getInventoryAndLedger(offFixture.materialId, offFixture.jobId);
    if (offAfter.inventoryQty !== offBefore.inventoryQty - 2 || offAfter.materialStock !== offBefore.materialStock - 2) {
      throw new Error(`Flag OFF stock delta mismatch: beforeInv=${offBefore.inventoryQty}, afterInv=${offAfter.inventoryQty}, beforeStock=${offBefore.materialStock}, afterStock=${offAfter.materialStock}`);
    }

    if (offAfter.movementCount !== offBefore.movementCount + 1 || !offAfter.hasUsage) {
      throw new Error('Flag OFF ledger or usage record was not persisted correctly.');
    }

    const offViewerFixture = await createFixture(runId, 'off-viewer');
    fixtures.push(offViewerFixture);

    const offViewerBefore = await getInventoryAndLedger(offViewerFixture.materialId, offViewerFixture.jobId);
    const offViewerAttempt = await requestJson(`${nextBaseUrl}/api/jobs/${offViewerFixture.jobId}/consume-material`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: viewerSessionOff.cookieHeader,
      },
      body: JSON.stringify({ materialId: offViewerFixture.materialId, width_mm: 100, quantity: 1, unit: 'pcs' }),
    });

    if (offViewerAttempt.status !== 403) {
      throw new Error(`Flag OFF unauthorized consume should return 403, got ${offViewerAttempt.status}`);
    }

    const offViewerAfter = await getInventoryAndLedger(offViewerFixture.materialId, offViewerFixture.jobId);
    if (offViewerAfter.inventoryQty !== offViewerBefore.inventoryQty || offViewerAfter.movementCount !== offViewerBefore.movementCount) {
      throw new Error('Flag OFF unauthorized consume mutated inventory or ledger.');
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
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    backendProcess = backendOnProcess;
    const backendLogs = captureChildLogs('backend-on', backendOnProcess);
    await waitForHttp(`${backendBaseUrl}/health`, 45000, backendOnProcess, 'backend-on-health', backendLogs);

    const nextOnProcess = spawnNextDevServer({
      ...baseEnv,
      MATERIALS_CONSUMPTION_BACKEND_DELEGATION: 'true',
      PRODUCTION_LIFECYCLE_BACKEND_TOKEN: delegatedSecret,
      PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN: delegatedSecret,
      MATERIALS_CONSUMPTION_BACKEND_TOKEN: delegatedSecret,
      MATERIALS_CONSUMPTION_BACKEND_BASE_URL: backendBaseUrl,
    });
    nextProcess = nextOnProcess;
    const nextLogsOn = captureChildLogs('next-on', nextOnProcess);
    await waitForHttp(`${nextBaseUrl}/api/auth/csrf`, 60000, nextOnProcess, 'next-on-csrf', nextLogsOn);

    const adminSessionOn = await loginWithCredentials(adminUser.email, adminUser.password);
    const viewerSessionOn = await loginWithCredentials(viewerUser.email, viewerUser.password);

    const onFixture = await createFixture(runId, 'on');
    fixtures.push(onFixture);

    const onBefore = await getInventoryAndLedger(onFixture.materialId, onFixture.jobId);
    const onConsume = await requestJson(`${nextBaseUrl}/api/jobs/${onFixture.jobId}/consume-material`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminSessionOn.cookieHeader,
      },
      body: JSON.stringify({ materialId: onFixture.materialId, width_mm: 100, quantity: 2, unit: 'pcs' }),
    });

    const onBody = asRecord(onConsume.body);
    if (onConsume.status !== 201 || onBody?.ok !== true) {
      throw new Error(`Flag ON material consumption failed: status=${onConsume.status} body=${JSON.stringify(onConsume.body)}`);
    }

    const onAfter = await getInventoryAndLedger(onFixture.materialId, onFixture.jobId);
    if (onAfter.inventoryQty !== onBefore.inventoryQty - 2 || onAfter.movementCount !== onBefore.movementCount + 1) {
      throw new Error('Flag ON inventory/ledger mutation mismatch.');
    }

    const duplicateAttempt = await requestJson(`${nextBaseUrl}/api/jobs/${onFixture.jobId}/consume-material`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminSessionOn.cookieHeader,
      },
      body: JSON.stringify({ materialId: onFixture.materialId, width_mm: 100, quantity: 2, unit: 'pcs' }),
    });

    if (duplicateAttempt.status !== 409) {
      throw new Error(`Duplicate consume should return 409, got ${duplicateAttempt.status}`);
    }

    const duplicateAfter = await getInventoryAndLedger(onFixture.materialId, onFixture.jobId);
    if (duplicateAfter.inventoryQty !== onAfter.inventoryQty || duplicateAfter.movementCount !== onAfter.movementCount) {
      throw new Error('Duplicate consume mutated inventory or ledger unexpectedly.');
    }

    const insufficientFixture = await createFixture(runId, 'insufficient');
    fixtures.push(insufficientFixture);
    const client = createIntegrationPrismaClient();
    try {
      await client.prisma.material.update({ where: { id: insufficientFixture.materialId }, data: { stock: 1 } });
      await client.prisma.inventoryItem.update({ where: { materialId: insufficientFixture.materialId }, data: { quantity: 1 } });
    } finally {
      await client.close();
    }

    const insufficientBefore = await getInventoryAndLedger(insufficientFixture.materialId, insufficientFixture.jobId);
    const insufficientAttempt = await requestJson(`${nextBaseUrl}/api/jobs/${insufficientFixture.jobId}/consume-material`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminSessionOn.cookieHeader,
      },
      body: JSON.stringify({ materialId: insufficientFixture.materialId, width_mm: 100, quantity: 2, unit: 'pcs' }),
    });

    if (insufficientAttempt.status !== 409) {
      throw new Error(`Insufficient stock should return 409, got ${insufficientAttempt.status}`);
    }

    const insufficientAfter = await getInventoryAndLedger(insufficientFixture.materialId, insufficientFixture.jobId);
    if (insufficientAfter.inventoryQty !== insufficientBefore.inventoryQty || insufficientAfter.movementCount !== insufficientBefore.movementCount) {
      throw new Error('Insufficient-stock request mutated inventory or ledger.');
    }

    const missingJobAttempt = await requestJson(`${nextBaseUrl}/api/jobs/job-missing-${runId}/consume-material`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminSessionOn.cookieHeader,
      },
      body: JSON.stringify({ materialId: onFixture.materialId, width_mm: 100, quantity: 1, unit: 'pcs' }),
    });

    if (missingJobAttempt.status !== 404) {
      throw new Error(`Missing job should return 404, got ${missingJobAttempt.status}`);
    }

    const invalidQuantityAttempt = await requestJson(`${nextBaseUrl}/api/jobs/${onFixture.jobId}/consume-material`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminSessionOn.cookieHeader,
      },
      body: JSON.stringify({ materialId: onFixture.materialId, width_mm: 100, quantity: 0, unit: 'pcs' }),
    });

    if (invalidQuantityAttempt.status !== 400) {
      throw new Error(`Invalid quantity should return 400, got ${invalidQuantityAttempt.status}`);
    }

    const onViewerFixture = await createFixture(runId, 'on-viewer');
    fixtures.push(onViewerFixture);
    const onViewerBefore = await getInventoryAndLedger(onViewerFixture.materialId, onViewerFixture.jobId);

    const onViewerAttempt = await requestJson(`${nextBaseUrl}/api/jobs/${onViewerFixture.jobId}/consume-material`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: viewerSessionOn.cookieHeader,
      },
      body: JSON.stringify({ materialId: onViewerFixture.materialId, width_mm: 100, quantity: 1, unit: 'pcs' }),
    });

    if (onViewerAttempt.status !== 403) {
      throw new Error(`Flag ON unauthorized consume should return 403, got ${onViewerAttempt.status}`);
    }

    const onViewerAfter = await getInventoryAndLedger(onViewerFixture.materialId, onViewerFixture.jobId);
    if (onViewerAfter.inventoryQty !== onViewerBefore.inventoryQty || onViewerAfter.movementCount !== onViewerBefore.movementCount) {
      throw new Error('Flag ON unauthorized consume mutated inventory or ledger.');
    }

    if (backendProcess && !backendProcess.killed) {
      backendProcess.kill('SIGTERM');
    }
    backendProcess = null;

    const unavailableFixture = await createFixture(runId, 'backend-down');
    fixtures.push(unavailableFixture);
    const unavailableBefore = await getInventoryAndLedger(unavailableFixture.materialId, unavailableFixture.jobId);

    const backendUnavailableAttempt = await requestJson(`${nextBaseUrl}/api/jobs/${unavailableFixture.jobId}/consume-material`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        cookie: adminSessionOn.cookieHeader,
      },
      body: JSON.stringify({ materialId: unavailableFixture.materialId, width_mm: 100, quantity: 1, unit: 'pcs' }),
    });

    if (![503, 504].includes(backendUnavailableAttempt.status)) {
      throw new Error(`Backend unavailable should return 503/504, got ${backendUnavailableAttempt.status}`);
    }

    const unavailableAfter = await getInventoryAndLedger(unavailableFixture.materialId, unavailableFixture.jobId);
    if (unavailableAfter.inventoryQty !== unavailableBefore.inventoryQty || unavailableAfter.movementCount !== unavailableBefore.movementCount) {
      throw new Error('Backend-unavailable attempt mutated inventory or ledger.');
    }

    runVitestForIntegrity();

    console.log('Materials pilot verification passed: flag OFF/ON HTTP flows, delegated auth, denied mutations, duplicate behavior, backend-unavailable handling, concurrency and rollback checks passed.');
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
      console.error('Materials pilot cleanup warning:', cleanupError);
    }
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
});
