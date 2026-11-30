import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import bcrypt from 'bcryptjs';

import { buildDelegatedIdentityHeaders } from '@/lib/backend-delegated-auth';
import {
  buildReceiptCommandIdentity,
  normalizeReceiptLines,
  type ReceiptCommandLine,
} from '@/modules/purchasing/application/receiptCommandIdentity';
import { createIntegrationPrismaClient } from '@/test/integration-prisma';
import { getTestDatabaseConfig } from '@/test/test-db';

const backendHost = '127.0.0.1';
const nextPort = 3127;
const backendPortA = 4100;
const backendPortB = 4101;
const nextBaseUrl = `http://${backendHost}:${nextPort}`;
const backendBaseUrlA = `http://${backendHost}:${backendPortA}`;
const backendBaseUrlB = `http://${backendHost}:${backendPortB}`;
const nextCliEntry = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
const backendEntry = path.join(process.cwd(), 'backend', 'dist', 'backend', 'src', 'main.js');
const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const delegatedSecret = process.env.DELEGATED_REPLAY_SHARED_SECRET?.trim() || `arch028-secret-${runId}`;
const nextAuthSecret = process.env.DELEGATED_REPLAY_NEXTAUTH_SECRET?.trim() || `arch028-nextauth-${runId}`;

process.env.NESTJS_BACKEND_SHARED_SECRET = delegatedSecret;
process.env.BACKEND_SHARED_SECRET = delegatedSecret;

type HttpJson = {
  status: number;
  headers: Headers;
  body: unknown;
};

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

function normalizeLines(lines: Array<{ materialId?: string; quantity?: unknown; unit?: unknown }>): ReceiptCommandLine[] {
  return normalizeReceiptLines(lines);
}

function assertTestDatabase(): string {
  const rawDb = process.env.TEST_DATABASE_URL;
  if (!rawDb) {
    fail('TEST_DATABASE_URL is required for delegated replay verification.');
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
      fail('Unable to verify PostgreSQL identity: empty response.');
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
        reject(new Error(`${label} port ${port} is already in use.`));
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
      // retry
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  fail(`Timed out waiting for ${label} at ${url}`);
}

async function requestJson(url: string, init: RequestInit & { cookieHeader?: string } = {}): Promise<HttpJson> {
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

async function loginWithCredentials(baseUrl: string, email: string, password: string): Promise<{ cookieHeader: string }> {
  const csrfResponse = await requestJson(`${baseUrl}/api/auth/csrf`, { method: 'GET' });
  const csrfBody = (csrfResponse.body ?? {}) as { csrfToken?: unknown };
  const csrfToken = typeof csrfBody.csrfToken === 'string' ? csrfBody.csrfToken : '';

  if (csrfResponse.status !== 200 || !csrfToken) {
    fail(`Failed to obtain CSRF token: status=${csrfResponse.status}`);
  }

  const csrfCookies = extractSetCookies(csrfResponse.headers);
  const csrfCookieHeader = mergeCookiePairs(csrfCookies);

  const formBody = new URLSearchParams({
    csrfToken,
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

  if (!mergedCookieHeader || !/session-token/i.test(mergedCookieHeader)) {
    const callbackBody = await callbackResponse.text();
    fail(`Credentials login failed to produce a session cookie. status=${callbackResponse.status}; body=${callbackBody.slice(0, 240)}`);
  }

  return { cookieHeader: mergedCookieHeader };
}

async function createPilotUser(role: 'ADMIN' | 'VIEWER', label: string): Promise<PilotUser> {
  const client = createIntegrationPrismaClient();
  const email = `arch028-${label}-${runId}@example.test`;
  const password = `A28!${Math.random().toString(36).slice(2, 10)}-${Math.floor(Math.random() * 10_000)}`;

  try {
    const created = await client.prisma.user.create({
      data: {
        email,
        name: `ARCH-028 ${label}`,
        password: await bcrypt.hash(password, 10),
        role,
        active: true,
      },
      select: { id: true, email: true, role: true },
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
        name: `arch028-cat-${runId}-${Math.random().toString(36).slice(2, 7)}`,
        description: 'ARCH-028 replay fixture',
        active: true,
      },
      select: { id: true },
    });

    const material = await client.prisma.material.create({
      data: {
        name: `arch028-material-${runId}-${Math.random().toString(36).slice(2, 7)}`,
        sku: `arch028-sku-${runId}-${Math.random().toString(36).slice(2, 7)}`,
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
        name: `arch028-supplier-${runId}-${Math.random().toString(36).slice(2, 7)}`,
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

async function readSnapshot(fixture: Fixture): Promise<Snapshot> {
  const client = createIntegrationPrismaClient();

  try {
    const po = await client.prisma.purchaseOrder.findUnique({
      where: { id: fixture.purchaseOrderId },
      select: { status: true },
    });

    if (!po) {
      fail(`Fixture PO not found: ${fixture.purchaseOrderId}`);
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
      },
    });

    return {
      poStatus: po.status,
      inventoryQuantity: Number(inventory?.quantity ?? 0),
      movementCount,
    };
  } finally {
    await client.close();
  }
}

async function readCommandEvent(commandId: string): Promise<{ exists: boolean; metadata: unknown }> {
  const client = createIntegrationPrismaClient();

  try {
    const event = await client.prisma.purchaseOrderEvent.findUnique({
      where: { id: commandId },
      select: { id: true, metadata: true },
    });

    return {
      exists: Boolean(event),
      metadata: event?.metadata ?? null,
    };
  } finally {
    await client.close();
  }
}

function startBackend(port: number, testDatabaseUrl: string): { child: ChildProcess; output: ReturnType<typeof attachOutput> } {
  const child = spawn(process.execPath, ['-r', path.join(process.cwd(), 'scripts', 'register-dist-alias.js'), backendEntry], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      BACKEND_HOST: backendHost,
      BACKEND_PORT: String(port),
      TEST_DATABASE_URL: testDatabaseUrl,
      DATABASE_URL: testDatabaseUrl,
      NESTJS_BACKEND_SHARED_SECRET: delegatedSecret,
      PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN: delegatedSecret,
    },
  });

  return { child, output: attachOutput(child) };
}

function startNext(testDatabaseUrl: string): { child: ChildProcess; output: ReturnType<typeof attachOutput> } {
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
      BACKEND_PORT: String(backendPortA),
      PURCHASE_ORDER_RECEIVING_BACKEND_DELEGATION: 'true',
      PURCHASE_ORDER_RECEIVING_BACKEND_BASE_URL: backendBaseUrlA,
      NESTJS_BACKEND_SHARED_SECRET: delegatedSecret,
      PURCHASE_ORDER_RECEIVING_BACKEND_TOKEN: delegatedSecret,
    },
  });

  return { child, output: attachOutput(child) };
}

async function stopProcess(child: ChildProcess): Promise<void> {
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
}

async function sendBackendReceive(params: {
  baseUrl: string;
  fixture: Fixture;
  lines: ReceiptCommandLine[];
  user: PilotUser;
  commandId: string;
  issuedAt?: number;
  audience?: string;
  scope?: string;
  tamperSignature?: boolean;
}): Promise<HttpJson> {
  const commandIdentity = buildReceiptCommandIdentity({
    purchaseOrderId: params.fixture.purchaseOrderId,
    actorUserId: params.user.id,
    lines: params.lines,
    commandId: params.commandId,
  });

  const headers = buildDelegatedIdentityHeaders({
    userId: params.user.id,
    email: params.user.email,
    role: params.user.role,
    scope: params.scope ?? 'purchase-receiving',
    audience: params.audience ?? 'sanduta-art-backend',
    issuedAt: params.issuedAt,
    command: {
      commandId: commandIdentity.commandId,
      resourceId: commandIdentity.resourceId,
      method: commandIdentity.method,
      payloadHash: commandIdentity.payloadHash,
    },
  });

  if (params.tamperSignature) {
    headers['x-sanduta-delegated-signature'] = `${headers['x-sanduta-delegated-signature']}tampered`;
  }

  return requestJson(`${params.baseUrl}/dev/purchase-orders/${params.fixture.purchaseOrderId}/receive`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({
      receivedQuantities: params.lines,
    }),
  });
}

function extractErrorMessage(body: unknown): string {
  if (typeof body === 'string') {
    return body;
  }

  if (body && typeof body === 'object') {
    const payload = body as Record<string, unknown>;
    if (typeof payload.error === 'string') {
      return payload.error;
    }
  }

  return JSON.stringify(body);
}

async function main(): Promise<void> {
  const testDatabaseUrl = assertTestDatabase();
  await assertDatabaseIdentity();
  await assertPortFree(nextPort, 'Next pilot');
  await assertPortFree(backendPortA, 'Backend A pilot');
  await assertPortFree(backendPortB, 'Backend B pilot');

  const admin = await createPilotUser('ADMIN', 'replay-admin');
  const viewer = await createPilotUser('VIEWER', 'replay-viewer');

  let mandatoryPassed = 0;
  const mandatoryTotal = 15;

  const backendA = startBackend(backendPortA, testDatabaseUrl);
  const backendB = startBackend(backendPortB, testDatabaseUrl);
  const next = startNext(testDatabaseUrl);

  await waitForJsonOk(`${backendBaseUrlA}/health`, 'backend A health', backendA.child, backendA.output, 30000);
  await waitForJsonOk(`${backendBaseUrlB}/health`, 'backend B health', backendB.child, backendB.output, 30000);
  await waitForJsonOk(`${nextBaseUrl}/api/auth/csrf`, 'next auth csrf', next.child, next.output, 60000);

  try {
    const adminLogin = await loginWithCredentials(nextBaseUrl, admin.email, admin.password);
    await loginWithCredentials(nextBaseUrl, viewer.email, viewer.password);

    const fixture1 = await createFixture();
    const payload1 = { receivedQuantities: [{ materialId: fixture1.materialId, quantity: 5, unit: 'pcs' }] };
    const before1 = await readSnapshot(fixture1);

    const nextFirst = await requestJson(`${nextBaseUrl}/api/purchase-orders/${fixture1.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      cookieHeader: adminLogin.cookieHeader,
      body: JSON.stringify(payload1),
    });

    if (nextFirst.status !== 200) {
      fail(`Expected first delegated Next receive 200, got ${nextFirst.status}. ${extractErrorMessage(nextFirst.body)}`);
    }
    mandatoryPassed += 1;

    const afterFirst = await readSnapshot(fixture1);
    if (afterFirst.inventoryQuantity !== before1.inventoryQuantity + 5 || afterFirst.movementCount !== before1.movementCount + 1) {
      fail('First delegated receive did not produce expected inventory/ledger mutation.');
    }

    const nextReplay = await requestJson(`${nextBaseUrl}/api/purchase-orders/${fixture1.purchaseOrderId}/receive`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      cookieHeader: adminLogin.cookieHeader,
      body: JSON.stringify(payload1),
    });

    if (![200, 400].includes(nextReplay.status)) {
      fail(`Expected replay via Next to be safely handled (200/400), got ${nextReplay.status}`);
    }

    const afterReplay = await readSnapshot(fixture1);
    if (afterReplay.inventoryQuantity !== afterFirst.inventoryQuantity || afterReplay.movementCount !== afterFirst.movementCount) {
      fail('Exact replay via Next duplicated inventory or stock movement effects.');
    }

    const fixture2 = await createFixture();
    const baseCommand = `arch028-change-payload-${runId}`;
    const firstDirect = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture2,
      lines: normalizeLines([{ materialId: fixture2.materialId, quantity: 4, unit: 'pcs' }]),
      user: admin,
      commandId: baseCommand,
    });
    if (firstDirect.status !== 200) {
      fail(`Baseline direct command for payload-mismatch test failed: ${firstDirect.status}`);
    }

    const replayDirect = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture2,
      lines: normalizeLines([{ materialId: fixture2.materialId, quantity: 4, unit: 'pcs' }]),
      user: admin,
      commandId: baseCommand,
    });

    if (replayDirect.status !== 200) {
      const commandEvent = await readCommandEvent(baseCommand);
      fail(
        `Expected exact replay of successful direct command to return 200, got ${replayDirect.status}; commandEventExists=${commandEvent.exists}; metadata=${JSON.stringify(commandEvent.metadata)}`,
      );
    }
    mandatoryPassed += 1;

    const changedPayload = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture2,
      lines: normalizeLines([{ materialId: fixture2.materialId, quantity: 6, unit: 'pcs' }]),
      user: admin,
      commandId: baseCommand,
    });

    if (changedPayload.status !== 409) {
      fail(`Expected same command identifier with changed payload to be rejected (409), got ${changedPayload.status}`);
    }
    mandatoryPassed += 1;

    const fixture3 = await createFixture();
    const differentResource = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture3,
      lines: normalizeLines([{ materialId: fixture3.materialId, quantity: 3, unit: 'pcs' }]),
      user: admin,
      commandId: baseCommand,
    });

    if (differentResource.status !== 409) {
      fail(`Expected same identifier on different resource to be rejected (409), got ${differentResource.status}`);
    }
    mandatoryPassed += 1;

    const fixture4 = await createFixture();
    const expired = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture4,
      lines: normalizeLines([{ materialId: fixture4.materialId, quantity: 2, unit: 'pcs' }]),
      user: admin,
      commandId: `arch028-expired-${runId}`,
      issuedAt: Date.now() - 5 * 60_000,
    });

    if (expired.status !== 401) {
      fail(`Expected expired delegated command to be rejected with 401, got ${expired.status}`);
    }
    mandatoryPassed += 1;

    const invalidSignature = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture4,
      lines: normalizeLines([{ materialId: fixture4.materialId, quantity: 2, unit: 'pcs' }]),
      user: admin,
      commandId: `arch028-invalid-signature-${runId}`,
      tamperSignature: true,
    });

    if (invalidSignature.status !== 401) {
      fail(`Expected invalid delegated signature rejection (401), got ${invalidSignature.status}`);
    }
    mandatoryPassed += 1;

    const wrongScope = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture4,
      lines: normalizeLines([{ materialId: fixture4.materialId, quantity: 2, unit: 'pcs' }]),
      user: admin,
      commandId: `arch028-wrong-scope-${runId}`,
      scope: 'production-lifecycle',
    });

    const wrongAudience = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture4,
      lines: normalizeLines([{ materialId: fixture4.materialId, quantity: 2, unit: 'pcs' }]),
      user: admin,
      commandId: `arch028-wrong-audience-${runId}`,
      audience: 'another-backend',
    });

    if (![401, 403].includes(wrongScope.status) || ![401, 403].includes(wrongAudience.status)) {
      fail(`Expected wrong scope/audience rejections (401/403), got scope=${wrongScope.status}, audience=${wrongAudience.status}`);
    }
    mandatoryPassed += 1;

    const fixture5 = await createFixture();
    const clientForRole = createIntegrationPrismaClient();
    try {
      await clientForRole.prisma.user.update({ where: { id: admin.id }, data: { role: 'VIEWER' } });
    } finally {
      await clientForRole.close();
    }

    const stalePermission = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture5,
      lines: normalizeLines([{ materialId: fixture5.materialId, quantity: 2, unit: 'pcs' }]),
      user: { ...admin, role: 'ADMIN' },
      commandId: `arch028-stale-role-${runId}`,
    });

    if (stalePermission.status !== 403) {
      fail(`Expected stale/insufficient role rejection 403, got ${stalePermission.status}`);
    }

    const restoreClient = createIntegrationPrismaClient();
    try {
      await restoreClient.prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
    } finally {
      await restoreClient.close();
    }
    mandatoryPassed += 1;

    const fixture6 = await createFixture();
    const concurrentCommandId = `arch028-concurrent-local-${runId}`;
    const concurrentLines = normalizeLines([{ materialId: fixture6.materialId, quantity: 5, unit: 'pcs' }]);
    const beforeConcurrent = await readSnapshot(fixture6);

    const [concurrentA, concurrentB] = await Promise.all([
      sendBackendReceive({
        baseUrl: backendBaseUrlA,
        fixture: fixture6,
        lines: concurrentLines,
        user: admin,
        commandId: concurrentCommandId,
      }),
      sendBackendReceive({
        baseUrl: backendBaseUrlA,
        fixture: fixture6,
        lines: concurrentLines,
        user: admin,
        commandId: concurrentCommandId,
      }),
    ]);

    const statusesLocal = [concurrentA.status, concurrentB.status].sort((a, b) => a - b);
    if (!(statusesLocal[0] === 200 && (statusesLocal[1] === 200 || statusesLocal[1] === 409))) {
      fail(`Expected concurrent same-command local outcomes [200,200|409], got [${statusesLocal.join(',')}]`);
    }

    const afterConcurrent = await readSnapshot(fixture6);
    if (afterConcurrent.inventoryQuantity !== beforeConcurrent.inventoryQuantity + 5 || afterConcurrent.movementCount !== beforeConcurrent.movementCount + 1) {
      fail('Concurrent duplicate command altered inventory/ledger more than once (single backend process).');
    }
    mandatoryPassed += 1;

    const fixture7 = await createFixture();
    const crossProcessCommandId = `arch028-concurrent-multi-${runId}`;
    const crossProcessLines = normalizeLines([{ materialId: fixture7.materialId, quantity: 7, unit: 'pcs' }]);
    const beforeMulti = await readSnapshot(fixture7);

    const [multiA, multiB] = await Promise.all([
      sendBackendReceive({
        baseUrl: backendBaseUrlA,
        fixture: fixture7,
        lines: crossProcessLines,
        user: admin,
        commandId: crossProcessCommandId,
      }),
      sendBackendReceive({
        baseUrl: backendBaseUrlB,
        fixture: fixture7,
        lines: crossProcessLines,
        user: admin,
        commandId: crossProcessCommandId,
      }),
    ]);

    const statusesMulti = [multiA.status, multiB.status].sort((a, b) => a - b);
    if (!(statusesMulti[0] === 200 && (statusesMulti[1] === 200 || statusesMulti[1] === 409))) {
      fail(`Expected multi-process same-command outcomes [200,200|409], got [${statusesMulti.join(',')}]`);
    }

    const afterMulti = await readSnapshot(fixture7);
    if (afterMulti.inventoryQuantity !== beforeMulti.inventoryQuantity + 7 || afterMulti.movementCount !== beforeMulti.movementCount + 1) {
      fail('Concurrent duplicate command altered inventory/ledger more than once (multi-process).');
    }
    mandatoryPassed += 1;

    const fixture8 = await createFixture();
    const preCommitFailureCommandId = `arch028-pre-commit-failure-${runId}`;
    const beforePreCommit = await readSnapshot(fixture8);
    const preCommitFailure = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture8,
      lines: normalizeLines([{ materialId: fixture8.materialId, quantity: 0, unit: 'pcs' }]),
      user: admin,
      commandId: preCommitFailureCommandId,
    });

    if (preCommitFailure.status !== 400) {
      fail(`Expected pre-commit business failure 400, got ${preCommitFailure.status}`);
    }

    const afterPreCommit = await readSnapshot(fixture8);
    if (afterPreCommit.inventoryQuantity !== beforePreCommit.inventoryQuantity || afterPreCommit.movementCount !== beforePreCommit.movementCount) {
      fail('Pre-commit failure mutated inventory/ledger unexpectedly.');
    }

    const preCommitEvent = await readCommandEvent(preCommitFailureCommandId);
    if (preCommitEvent.exists) {
      fail('Pre-commit failure unexpectedly persisted command event.');
    }
    mandatoryPassed += 1;

    const fixture9 = await createFixture();
    const dbFailureCommandId = `arch028-db-failure-${runId}`;
    const beforeDbFailure = await readSnapshot(fixture9);
    const dbFailureLines = normalizeLines([{ materialId: `arch028-missing-material-${runId}`, quantity: 5, unit: 'pcs' }]);
    const dbFailure = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture9,
      lines: dbFailureLines,
      user: admin,
      commandId: dbFailureCommandId,
    });

    if (dbFailure.status < 500) {
      fail(`Expected database failure during execution (5xx), got ${dbFailure.status}`);
    }

    const afterDbFailure = await readSnapshot(fixture9);
    if (afterDbFailure.inventoryQuantity !== beforeDbFailure.inventoryQuantity || afterDbFailure.movementCount !== beforeDbFailure.movementCount || afterDbFailure.poStatus !== beforeDbFailure.poStatus) {
      fail('Database failure during execution left partial mutation.');
    }

    const dbFailureEvent = await readCommandEvent(dbFailureCommandId);
    if (dbFailureEvent.exists) {
      fail('Database failure transaction persisted command event unexpectedly.');
    }
    mandatoryPassed += 1;

    const fixture10 = await createFixture();
    const timeoutReplayCommandId = `arch028-timeout-replay-${runId}`;
    const timeoutLines = normalizeLines([{ materialId: fixture10.materialId, quantity: 9, unit: 'pcs' }]);
    const beforeTimeout = await readSnapshot(fixture10);

    const firstTimeoutAttempt = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture10,
      lines: timeoutLines,
      user: admin,
      commandId: timeoutReplayCommandId,
    });

    if (firstTimeoutAttempt.status !== 200) {
      fail(`Expected first timeout-simulation command to succeed, got ${firstTimeoutAttempt.status}`);
    }

    const replayAfterTimeout = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture10,
      lines: timeoutLines,
      user: admin,
      commandId: timeoutReplayCommandId,
    });

    if (replayAfterTimeout.status !== 200) {
      fail(`Expected replay after uncertain client outcome to return idempotent 200, got ${replayAfterTimeout.status}`);
    }

    const afterTimeout = await readSnapshot(fixture10);
    if (afterTimeout.inventoryQuantity !== beforeTimeout.inventoryQuantity + 9 || afterTimeout.movementCount !== beforeTimeout.movementCount + 1) {
      fail('Replay after uncertain outcome duplicated inventory/ledger mutation.');
    }
    mandatoryPassed += 1;

    const newIdentifierAfterCommit = await sendBackendReceive({
      baseUrl: backendBaseUrlA,
      fixture: fixture10,
      lines: timeoutLines,
      user: admin,
      commandId: `arch028-new-id-after-receive-${runId}`,
    });

    if (newIdentifierAfterCommit.status !== 400) {
      fail(`Expected new command on already RECEIVED PO to follow business rules (400), got ${newIdentifierAfterCommit.status}`);
    }
    mandatoryPassed += 1;

    const noDupInventoryLedger = afterTimeout.inventoryQuantity === beforeTimeout.inventoryQuantity + 9 &&
      afterTimeout.movementCount === beforeTimeout.movementCount + 1;

    if (!noDupInventoryLedger) {
      fail('Duplicate inventory/ledger protection assertion failed.');
    }
    mandatoryPassed += 1;

    const skipped = mandatoryTotal - mandatoryPassed;
    if (skipped !== 0) {
      fail(`Mandatory replay assertions skipped: ${skipped}`);
    }

    console.log('Delegated replay protection gate passed.');
    console.log(`Mandatory assertions: total=${mandatoryTotal}, passed=${mandatoryPassed}, failed=0, skipped=0`);
    console.log('Verified: signed command identity, durable duplicate protection, concurrent replay handling, cross-process safety, and transactional rollback guarantees for purchase receiving.');
  } finally {
    await stopProcess(next.child);
    await stopProcess(backendA.child);
    await stopProcess(backendB.child);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
});
