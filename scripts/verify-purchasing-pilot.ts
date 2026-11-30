import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import bcrypt from 'bcryptjs';

import { buildDelegatedIdentityHeaders } from '@/lib/backend-delegated-auth';
import {
  buildReceiptCommandIdentity,
  normalizeReceiptLines,
} from '@/modules/purchasing/application/receiptCommandIdentity';
import { createIntegrationPrismaClient } from '@/test/integration-prisma';
import { getTestDatabaseConfig } from '@/test/test-db';

const nextCliEntry = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
const backendEntry = path.join(process.cwd(), 'backend', 'dist', 'backend', 'src', 'main.js');

const backendHost = '127.0.0.1';
const nextPort = 3127;
const backendPort = 4100;
const nextBaseUrl = `http://${backendHost}:${nextPort}`;
const backendBaseUrl = `http://${backendHost}:${backendPort}`;
const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const delegatedSecret = process.env.PURCHASING_PILOT_SHARED_SECRET?.trim() || `arch027b-purch-secret-${runId}`;
const nextAuthSecret = process.env.PURCHASING_PILOT_NEXTAUTH_SECRET?.trim() || `arch027b-nextauth-secret-${runId}`;

process.env.NESTJS_BACKEND_SHARED_SECRET = delegatedSecret;
process.env.BACKEND_SHARED_SECRET = delegatedSecret;

type PilotUser = {
  id: string;
  email: string;
  password: string;
  role: 'ADMIN' | 'VIEWER';
};

type Fixture = {
  purchaseOrderId: string;
  materialId: string;
};

type Snapshot = {
  poStatus: string;
  inventoryQuantity: number;
  movementCount: number;
};

function fail(message: string): never {
  throw new Error(message);
}

function assertTestDatabase(): string {
  const rawDb = process.env.TEST_DATABASE_URL;
  if (!rawDb) {
    fail('TEST_DATABASE_URL is required for the Purchasing pilot verification.');
  }

  const cfg = getTestDatabaseConfig(rawDb);
  if (cfg.host !== '127.0.0.1' || cfg.port !== '5434' || cfg.databaseName !== 'sanduta_test') {
    fail(`Unsafe test database: ${cfg.host}:${cfg.port}/${cfg.databaseName}. Expected 127.0.0.1:5434/sanduta_test.`);
  }

  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) {
    fail('DATABASE_URL must remain unset in parent process; isolated tests rely on TEST_DATABASE_URL propagation only.');
  }

  return rawDb;
}

async function assertDatabaseIdentity(): Promise<void> {
  const client = createIntegrationPrismaClient();

  try {
    const identity = await client.pool.query<{
      current_database: string;
      inet_server_addr: string | null;
      inet_server_port: number | null;
    }>(
      'SELECT current_database() AS current_database, inet_server_addr()::text AS inet_server_addr, inet_server_port() AS inet_server_port',
    );

    const row = identity.rows[0];
    if (!row) {
      fail('Unable to verify PostgreSQL identity: empty identity response.');
    }

    const addr = (row.inet_server_addr ?? '').split('/')[0] ?? '';
    if (row.current_database !== 'sanduta_test' || addr !== '127.0.0.1' || String(row.inet_server_port ?? '') !== '5434') {
      fail(
        `Connected to unexpected PostgreSQL target: db=${row.current_database}, host=${row.inet_server_addr ?? 'null'}, port=${String(row.inet_server_port ?? 'null')}`,
      );
    }
  } finally {
    await client.close();
  }
}

async function assertPortFree(port: number, label: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const server = net.createServer();

    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        reject(new Error(`${label} port ${port} is already in use. Stop conflicting test-owned processes first.`));
        return;
      }
      reject(error);
    });

    server.listen(port, backendHost, () => {
      server.close((closeError) => {
        if (closeError) {
          reject(closeError);
          return;
        }
        resolve();
      });
    });
  });
}

function attachOutput(child: ChildProcess) {
  let stdout = '';
  let stderr = '';

  child.stdout?.on('data', (chunk) => {
    stdout += String(chunk);
  });

  child.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });

  return {
    getStdout: () => stdout,
    getStderr: () => stderr,
  };
}

function describeChildCrash(label: string, child: ChildProcess, output: ReturnType<typeof attachOutput>): string {
  return [
    `${label} exited unexpectedly`,
    `pid=${child.pid ?? 'unknown'}`,
    `code=${child.exitCode ?? 'unknown'}`,
    output.getStdout().trim() ? `stdout:\n${output.getStdout().trim()}` : '',
    output.getStderr().trim() ? `stderr:\n${output.getStderr().trim()}` : '',
  ].filter(Boolean).join('\n');
}

async function waitForJsonOk(url: string, label: string, child: ChildProcess, output: ReturnType<typeof attachOutput>, timeoutMs = 60000): Promise<void> {
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    if (child.exitCode !== null) {
      fail(describeChildCrash(label, child, output));
    }

    try {
      const response = await fetch(url, { method: 'GET' });
      if (response.status === 200) {
        return;
      }
    } catch {
      // retry until timeout
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  fail(`Timed out waiting for ${label} at ${url}`);
}

async function requestJson(url: string, init: RequestInit & { cookieHeader?: string } = {}) {
  const headers = new Headers(init.headers ?? {});
  if (init.cookieHeader) {
    headers.set('cookie', init.cookieHeader);
  }

  const response = await fetch(url, {
    ...init,
    headers,
    redirect: init.redirect ?? 'manual',
  });

  const text = await response.text();
  let body: unknown = {};

  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = text;
  }

  return {
    status: response.status,
    headers: response.headers,
    body,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function extractSetCookies(headers: Headers): string[] {
  const withGetSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof withGetSetCookie.getSetCookie === 'function') {
    return withGetSetCookie.getSetCookie();
  }

  const raw = headers.get('set-cookie');
  if (!raw) {
    return [];
  }

  return raw.split(/,(?=[^;]+=[^;]+)/g).map((value) => value.trim()).filter(Boolean);
}

function mergeCookiePairs(cookieHeaders: string[]): string {
  const map = new Map<string, string>();

  for (const header of cookieHeaders) {
    const pair = header.split(';')[0]?.trim();
    if (!pair || !pair.includes('=')) {
      continue;
    }

    const eqIndex = pair.indexOf('=');
    const name = pair.slice(0, eqIndex);
    map.set(name, pair);
  }

  return Array.from(map.values()).join('; ');
}

async function loginWithCredentials(baseUrl: string, email: string, password: string): Promise<{ cookieHeader: string; sessionCookieName: string }> {
  const csrfResponse = await requestJson(`${baseUrl}/api/auth/csrf`, { method: 'GET' });
  const csrfBody = asRecord(csrfResponse.body);
  if (csrfResponse.status !== 200 || typeof csrfBody?.csrfToken !== 'string' || !csrfBody.csrfToken) {
    fail(`Failed to obtain CSRF token: status=${csrfResponse.status}`);
  }

  const csrfCookies = extractSetCookies(csrfResponse.headers);
  const csrfCookieHeader = mergeCookiePairs(csrfCookies);

  const formBody = new URLSearchParams({
    csrfToken: csrfBody.csrfToken,
    email,
    password,
    callbackUrl: `${baseUrl}/admin/purchase-orders`,
    json: 'true',
  });

  const callbackResponse = await fetch(`${baseUrl}/api/auth/callback/credentials`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      cookie: csrfCookieHeader,
      accept: 'application/json',
      'x-forwarded-proto': 'http',
      'x-forwarded-host': `127.0.0.1:${nextPort}`,
      'x-requested-with': 'XMLHttpRequest',
    },
    body: formBody.toString(),
    redirect: 'manual',
  });

  const callbackCookies = extractSetCookies(callbackResponse.headers);
  const mergedCookieHeader = mergeCookiePairs([...csrfCookies, ...callbackCookies]);

  const sessionCookie = callbackCookies
    .map((cookie) => cookie.split(';')[0] ?? '')
    .find((cookie) => /session-token/i.test(cookie));

  if (!sessionCookie || !mergedCookieHeader) {
    const callbackBody = await callbackResponse.text();
    fail(
      `Credentials login did not return a session cookie. status=${callbackResponse.status}; body=${callbackBody.slice(0, 240)}`,
    );
  }

  return {
    cookieHeader: mergedCookieHeader,
    sessionCookieName: sessionCookie.split('=')[0] ?? 'unknown',
  };
}

async function createPilotUser(role: 'ADMIN' | 'VIEWER', label: string): Promise<PilotUser> {
  const client = createIntegrationPrismaClient();
  const email = `arch027b-${label}-${runId}@example.test`;
  const password = `A27b!${Math.random().toString(36).slice(2, 10)}-${Math.floor(Math.random() * 10_000)}`;

  try {
    const created = await client.prisma.user.create({
      data: {
        email,
        name: `ARCH-027B ${label}`,
        password: await bcrypt.hash(password, 10),
        role,
        active: true,
      },
      select: {
        id: true,
        email: true,
        role: true,
      },
    });

    return {
      id: created.id,
      email: created.email,
      role: created.role as 'ADMIN' | 'VIEWER',
      password,
    };
  } finally {
    await client.close();
  }
}

async function createFixture(): Promise<Fixture> {
  const client = createIntegrationPrismaClient();

  try {
    const category = await client.prisma.materialCategory.create({
      data: {
        name: `arch027b-purch-cat-${runId}`,
        description: `ARCH-027B purchasing fixture ${runId}`,
        active: true,
      },
      select: { id: true },
    });

    const material = await client.prisma.material.create({
      data: {
        name: `arch027b-purch-material-${runId}`,
        sku: `arch027b-purch-sku-${runId}`,
        categoryId: category.id,
        materialType: 'CONSUMABIL',
        unit: 'pcs',
        stock: 0,
        wastePercent: 0,
        purchasePrice: 10,
        salePrice: 12,
        salePriceMode: 'amount',
        active: true,
      },
      select: { id: true },
    });

    const supplier = await client.prisma.supplier.create({
      data: {
        name: `arch027b-purch-supplier-${runId}`,
        defaultCurrency: 'MDL',
      },
      select: { id: true },
    });

    const purchaseOrder = await client.prisma.purchaseOrder.create({
      data: {
        supplierId: supplier.id,
        status: 'SENT',
        currency: 'MDL',
        totalCost: '200.00',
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
      select: { id: true },
    });

    return {
      purchaseOrderId: purchaseOrder.id,
      materialId: material.id,
    };
  } finally {
    await client.close();
  }
}

function buildPurchaseReceivingDelegatedHeaders(input: {
  userId: string;
  email: string;
  role: string;
  resourceId: string;
  receivedQuantities: Array<{ materialId?: string; quantity?: number | string; unit?: string | null }>;
  commandId?: string;
}) {
  const normalizedLines = normalizeReceiptLines(
    input.receivedQuantities.map((item) => ({
      materialId: item.materialId,
      quantity: item.quantity,
      unit: item.unit,
    })),
  );

  const command = buildReceiptCommandIdentity({
    purchaseOrderId: input.resourceId,
    actorUserId: input.userId,
    lines: normalizedLines,
    commandId: input.commandId,
  });

  return buildDelegatedIdentityHeaders({
    userId: input.userId,
    email: input.email,
    role: input.role,
    scope: 'purchase-receiving',
    command: {
      commandId: command.commandId,
      resourceId: command.resourceId,
      method: command.method,
      payloadHash: command.payloadHash,
    },
  });
}

async function readSnapshot(fixture: Fixture): Promise<Snapshot> {
  const client = createIntegrationPrismaClient();

  try {
    const purchaseOrder = await client.prisma.purchaseOrder.findUnique({
      where: { id: fixture.purchaseOrderId },
      select: { status: true },
    });

    if (!purchaseOrder) {
      fail(`Fixture PO not found while snapshotting: ${fixture.purchaseOrderId}`);
    }

    const inventory = await client.prisma.inventoryItem.findUnique({
      where: { materialId: fixture.materialId },
      select: { quantity: true },
    });

    const movementCount = await client.prisma.stockMovement.count({
      where: {
        referenceType: 'purchase_order',
        referenceId: fixture.purchaseOrderId,
        materialId: fixture.materialId,
        direction: 'IN',
        type: 'PURCHASE_RECEIPT',
      },
    });

    return {
      poStatus: purchaseOrder.status,
      inventoryQuantity: Number(inventory?.quantity ?? 0),
      movementCount,
    };
  } finally {
    await client.close();
  }
}

function startBackend(testDatabaseUrl: string): { child: ChildProcess; output: ReturnType<typeof attachOutput> } {
  const child = spawn(process.execPath, ['-r', path.join(process.cwd(), 'scripts', 'register-dist-alias.js'), backendEntry], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      BACKEND_HOST: backendHost,
      BACKEND_PORT: String(backendPort),
      TEST_DATABASE_URL: testDatabaseUrl,
      DATABASE_URL: testDatabaseUrl,
      NESTJS_BACKEND_SHARED_SECRET: delegatedSecret,
      PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN: delegatedSecret,
    },
  });

  return { child, output: attachOutput(child) };
}

function startNext(testDatabaseUrl: string, sharedSecret: string): { child: ChildProcess; output: ReturnType<typeof attachOutput> } {
  const child = spawn(process.execPath, [nextCliEntry, 'dev', '-p', String(nextPort)], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      NEXTAUTH_SECRET: nextAuthSecret,
      NEXTAUTH_URL: nextBaseUrl,
      TEST_DATABASE_URL: testDatabaseUrl,
      DATABASE_URL: testDatabaseUrl,
      BACKEND_HOST: backendHost,
      BACKEND_PORT: String(backendPort),
      PURCHASE_ORDER_RECEIVING_BACKEND_DELEGATION: 'true',
      PURCHASE_ORDER_RECEIVING_BACKEND_BASE_URL: backendBaseUrl,
      NESTJS_BACKEND_SHARED_SECRET: sharedSecret,
      PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN: sharedSecret,
    },
  });

  return { child, output: attachOutput(child) };
}

async function stopProcess(child: ChildProcess, label: string): Promise<void> {
  void label;
  if (child.exitCode !== null || child.killed) {
    return;
  }

  child.kill('SIGTERM');

  await new Promise<void>((resolve) => {
    const timeout = setTimeout(() => {
      if (child.exitCode === null) {
        child.kill('SIGKILL');
      }
      resolve();
    }, 5000);

    child.once('exit', () => {
      clearTimeout(timeout);
      resolve();
    });
  });

  // Accept signal-based termination during cleanup (common on Windows).
}

async function main(): Promise<void> {
  const testDatabaseUrl = assertTestDatabase();
  await assertDatabaseIdentity();
  await assertPortFree(backendPort, 'Backend pilot');
  await assertPortFree(nextPort, 'Next.js pilot');

  const admin = await createPilotUser('ADMIN', 'purchasing-admin');
  const viewer = await createPilotUser('VIEWER', 'purchasing-viewer');
  const fixture = await createFixture();

  const qty = 5;
  const payload = {
    receivedQuantities: [{ materialId: fixture.materialId, quantity: qty, unit: 'pcs' }],
  };

  let mandatoryPassed = 0;
  const mandatoryTotal = 9;

  const backend = startBackend(testDatabaseUrl);
  await waitForJsonOk(`${backendBaseUrl}/health`, 'backend health', backend.child, backend.output, 30000);

  let nextWrongSecret: { child: ChildProcess; output: ReturnType<typeof attachOutput> } | null = null;
  let nextCorrectSecret: { child: ChildProcess; output: ReturnType<typeof attachOutput> } | null = null;

  try {
    const missingHeadersBackend = await requestJson(`${backendBaseUrl}/dev/purchase-orders/${fixture.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (missingHeadersBackend.status !== 401) {
      fail(`Expected backend 401 for missing delegated headers, got ${missingHeadersBackend.status}`);
    }

    const forgedHeaders = buildDelegatedIdentityHeaders({
      userId: admin.id,
      email: admin.email,
      role: admin.role,
      scope: 'purchase-receiving',
    });
    forgedHeaders['x-sanduta-delegated-signature'] = `${forgedHeaders['x-sanduta-delegated-signature']}forged`;

    const forgedBackend = await requestJson(`${backendBaseUrl}/dev/purchase-orders/${fixture.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...forgedHeaders,
      },
      body: JSON.stringify(payload),
    });

    if (forgedBackend.status !== 401) {
      fail(`Expected backend 401 for forged delegated signature, got ${forgedBackend.status}`);
    }

    mandatoryPassed += 1;

    const validDirectHeaders = buildPurchaseReceivingDelegatedHeaders({
      userId: admin.id,
      email: admin.email,
      role: admin.role,
      resourceId: `arch027b-missing-direct-${runId}`,
      receivedQuantities: payload.receivedQuantities,
    });

    const directAuthAccepted = await requestJson(
      `${backendBaseUrl}/dev/purchase-orders/arch027b-missing-direct-${runId}/receive`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '127.0.0.1',
          ...validDirectHeaders,
        },
        body: JSON.stringify(payload),
      },
    );

    if (directAuthAccepted.status !== 404) {
      fail(`Expected backend 404 (auth accepted) for valid delegated call against missing PO, got ${directAuthAccepted.status}`);
    }

    mandatoryPassed += 1;

    nextWrongSecret = startNext(testDatabaseUrl, `wrong-${delegatedSecret}`);
    await waitForJsonOk(`${nextBaseUrl}/api/auth/csrf`, 'next auth csrf (probe)', nextWrongSecret.child, nextWrongSecret.output, 60000);

    const adminProbe = await loginWithCredentials(nextBaseUrl, admin.email, admin.password);
    const probeResponse = await requestJson(`${nextBaseUrl}/api/purchase-orders/${fixture.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      cookieHeader: adminProbe.cookieHeader,
      body: JSON.stringify(payload),
    });

    if (![401, 403].includes(probeResponse.status)) {
      fail(`Expected delegated probe failure (401/403) with wrong shared secret, got ${probeResponse.status}`);
    }

    mandatoryPassed += 1;

    await stopProcess(nextWrongSecret.child, 'next wrong-secret process');
    nextWrongSecret = null;
    await assertPortFree(nextPort, 'Next.js pilot');

    nextCorrectSecret = startNext(testDatabaseUrl, delegatedSecret);
    await waitForJsonOk(`${nextBaseUrl}/api/auth/csrf`, 'next auth csrf', nextCorrectSecret.child, nextCorrectSecret.output, 60000);

    const adminLogin = await loginWithCredentials(nextBaseUrl, admin.email, admin.password);
    if (!adminLogin.sessionCookieName.toLowerCase().includes('session-token')) {
      fail(`Unexpected NextAuth session cookie name: ${adminLogin.sessionCookieName}`);
    }

    const before = await readSnapshot(fixture);
    if (before.poStatus !== 'SENT') {
      fail(`Fixture PO must start in SENT status; got ${before.poStatus}`);
    }

    const positive = await requestJson(`${nextBaseUrl}/api/purchase-orders/${fixture.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      cookieHeader: adminLogin.cookieHeader,
      body: JSON.stringify(payload),
    });

    if (positive.status !== 200) {
      fail(`Expected admin delegated receive 200, got ${positive.status}. body=${JSON.stringify(positive.body)}`);
    }

    const afterPositive = await readSnapshot(fixture);
    if (afterPositive.poStatus !== 'RECEIVED') {
      fail(`Expected PO status RECEIVED after successful receipt, got ${afterPositive.poStatus}`);
    }

    if (afterPositive.inventoryQuantity !== before.inventoryQuantity + qty) {
      fail(`Expected inventory increment by ${qty}; before=${before.inventoryQuantity}, after=${afterPositive.inventoryQuantity}`);
    }

    if (afterPositive.movementCount !== before.movementCount + 1) {
      fail(`Expected one stock movement entry for successful receipt; before=${before.movementCount}, after=${afterPositive.movementCount}`);
    }

    mandatoryPassed += 3;

    const viewerLogin = await loginWithCredentials(nextBaseUrl, viewer.email, viewer.password);

    const beforeViewer = await readSnapshot(fixture);
    const viewerDenied = await requestJson(`${nextBaseUrl}/api/purchase-orders/${fixture.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      cookieHeader: viewerLogin.cookieHeader,
      body: JSON.stringify(payload),
    });

    if (viewerDenied.status !== 403) {
      fail(`Expected viewer denial 403, got ${viewerDenied.status}`);
    }

    const afterViewer = await readSnapshot(fixture);
    if (
      afterViewer.poStatus !== beforeViewer.poStatus ||
      afterViewer.inventoryQuantity !== beforeViewer.inventoryQuantity ||
      afterViewer.movementCount !== beforeViewer.movementCount
    ) {
      fail('Viewer denial mutated database state unexpectedly.');
    }

    mandatoryPassed += 1;

    const beforeDuplicate = await readSnapshot(fixture);
    const duplicate = await requestJson(`${nextBaseUrl}/api/purchase-orders/${fixture.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      cookieHeader: adminLogin.cookieHeader,
      body: JSON.stringify(payload),
    });

    const duplicateBody = asRecord(duplicate.body);
    if (duplicate.status !== 200 || duplicateBody?.ok !== true) {
      fail(`Duplicate receiving request should replay idempotently with 200 ok=true, got ${duplicate.status} body=${JSON.stringify(duplicate.body)}`);
    }

    const afterDuplicate = await readSnapshot(fixture);
    if (
      afterDuplicate.inventoryQuantity !== beforeDuplicate.inventoryQuantity ||
      afterDuplicate.movementCount !== beforeDuplicate.movementCount
    ) {
      fail('Duplicate receiving mutated stock or ledger unexpectedly.');
    }

    mandatoryPassed += 1;

    const missingPo = await requestJson(`${nextBaseUrl}/api/purchase-orders/arch027b-missing-po-${runId}/receive`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      cookieHeader: adminLogin.cookieHeader,
      body: JSON.stringify(payload),
    });

    if (missingPo.status !== 404) {
      fail(`Expected 404 for missing PO negative scenario, got ${missingPo.status}`);
    }

    mandatoryPassed += 1;

    const skipped = mandatoryTotal - mandatoryPassed;
    if (skipped !== 0) {
      fail(`Mandatory purchasing assertions skipped: ${skipped}`);
    }

    console.log('Purchasing lifecycle pilot gate passed.');
    console.log(`Fixture po=${fixture.purchaseOrderId} material=${fixture.materialId}`);
    console.log(`Mandatory assertions: total=${mandatoryTotal}, passed=${mandatoryPassed}, failed=0, skipped=0`);
    console.log('Verified: real delegated authenticated receive flow, inventory+ledger mutation, viewer denial immutability, duplicate protection, and missing PO negative scenario.');
  } finally {
    if (nextWrongSecret) {
      await stopProcess(nextWrongSecret.child, 'next wrong-secret process');
    }
    if (nextCorrectSecret) {
      await stopProcess(nextCorrectSecret.child, 'next correct-secret process');
    }
    await stopProcess(backend.child, 'backend process');
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
});
