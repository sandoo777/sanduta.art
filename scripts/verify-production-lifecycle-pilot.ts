import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import bcrypt from 'bcryptjs';

import { buildDelegatedIdentityHeaders } from '@/lib/backend-delegated-auth';
import { createIntegrationPrismaClient } from '@/test/integration-prisma';
import { getTestDatabaseConfig } from '@/test/test-db';

const backendEntry = path.join(process.cwd(), 'backend', 'dist', 'backend', 'src', 'main.js');
const nextCliEntry = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');

const backendHost = '127.0.0.1';
const nextPort = 3127;
const backendPort = 4100;
const nextBaseUrl = `http://${backendHost}:${nextPort}`;
const backendBaseUrl = `http://${backendHost}:${backendPort}`;
const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const delegatedSecret = process.env.PRODUCTION_PILOT_SHARED_SECRET?.trim() || `arch027b-prod-secret-${runId}`;
const nextAuthSecret = process.env.PRODUCTION_PILOT_NEXTAUTH_SECRET?.trim() || `arch027b-nextauth-secret-${runId}`;

process.env.NESTJS_BACKEND_SHARED_SECRET = delegatedSecret;
process.env.BACKEND_SHARED_SECRET = delegatedSecret;

type HttpJson = {
  status: number;
  headers: Headers;
  body: unknown;
};

type TestUser = {
  id: string;
  email: string;
  password: string;
  role: 'ADMIN' | 'VIEWER';
};

type ProductionFixture = {
  jobId: string;
  orderId: string;
};

function fail(message: string): never {
  throw new Error(message);
}

function assertTestDatabase(): string {
  const rawDb = process.env.TEST_DATABASE_URL;
  if (!rawDb) {
    fail('TEST_DATABASE_URL is required for the Production lifecycle pilot verification.');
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

async function loginWithCredentials(baseUrl: string, email: string, password: string): Promise<{ cookieHeader: string; sessionCookieName: string }> {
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
    callbackUrl: `${baseUrl}/admin/production`,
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

async function createTestUser(role: 'ADMIN' | 'VIEWER', label: string): Promise<TestUser> {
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

async function createProductionFixture(): Promise<ProductionFixture> {
  const client = createIntegrationPrismaClient();

  try {
    const category = await client.prisma.materialCategory.create({
      data: {
        name: `arch027b-prod-cat-${runId}`,
        description: `ARCH-027B production fixture ${runId}`,
        active: true,
      },
      select: { id: true },
    });

    const material = await client.prisma.material.create({
      data: {
        name: `arch027b-prod-material-${runId}`,
        sku: `arch027b-prod-sku-${runId}`,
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
      select: { id: true },
    });

    const printMethod = await client.prisma.printMethod.create({
      data: {
        name: `arch027b-prod-print-${runId}`,
        type: 'Digital',
        colorMode: 'CMYK',
        active: true,
        baseCost: 10,
        costPerM2: 5,
        materialIds: [material.id],
        description: `ARCH-027B production print fixture ${runId}`,
        compatibleMaterials: { connect: { id: material.id } },
      },
      select: { id: true },
    });

    const machine = await client.prisma.machine.create({
      data: {
        name: `arch027b-prod-machine-${runId}`,
        type: 'Digital Printer',
        equipmentType: 'DIGITAL_COLOR',
        productionMode: 'IN_HOUSE',
        status: 'AVAILABLE',
        costPerHour: 15,
        speed: '1 m²/oră',
        active: true,
        description: `ARCH-027B production machine fixture ${runId}`,
        compatibleMaterialIds: [material.id],
        compatiblePrintMethodIds: [printMethod.id],
      },
      select: { id: true },
    });

    const customer = await client.prisma.customer.create({
      data: {
        name: `arch027b-prod-customer-${runId}`,
        email: `arch027b-prod-customer-${runId}@example.test`,
        country: 'Moldova',
      },
      select: { id: true, name: true, email: true },
    });

    const order = await client.prisma.order.create({
      data: {
        customerName: customer.name,
        customerEmail: customer.email,
        totalPrice: 25,
        currency: 'MDL',
        source: 'ONLINE',
        channel: 'WEB',
        status: 'PENDING',
        paymentStatus: 'PENDING',
        deliveryAddress: 'ARCH-027B Production Address',
        city: 'Chișinău',
        country: 'Moldova',
      },
      select: { id: true },
    });

    const job = await client.prisma.productionJob.create({
      data: {
        orderId: order.id,
        name: `arch027b-prod-job-${runId}`,
        status: 'PENDING',
        priority: 'NORMAL',
        machineId: machine.id,
        printMethodId: printMethod.id,
        materialId: material.id,
      },
      select: { id: true, orderId: true },
    });

    return {
      jobId: job.id,
      orderId: job.orderId,
    };
  } finally {
    await client.close();
  }
}

async function readJobStatus(jobId: string): Promise<string> {
  const client = createIntegrationPrismaClient();

  try {
    const job = await client.prisma.productionJob.findUnique({
      where: { id: jobId },
      select: { status: true },
    });

    if (!job) {
      fail(`Fixture job not found while reading status: ${jobId}`);
    }

    return job.status;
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
      PRODUCTION_LIFECYCLE_BACKEND_TOKEN: delegatedSecret,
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
      PRODUCTION_LIFECYCLE_BACKEND_DELEGATION: 'true',
      PRODUCTION_LIFECYCLE_BACKEND_BASE_URL: backendBaseUrl,
      NESTJS_BACKEND_SHARED_SECRET: sharedSecret,
      PRODUCTION_LIFECYCLE_BACKEND_TOKEN: sharedSecret,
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

  const adminUser = await createTestUser('ADMIN', 'production-admin');
  const viewerUser = await createTestUser('VIEWER', 'production-viewer');
  const fixture = await createProductionFixture();

  let mandatoryPassed = 0;
  const mandatoryTotal = 7;

  const backend = startBackend(testDatabaseUrl);
  await waitForJsonOk(`${backendBaseUrl}/health`, 'backend health', backend.child, backend.output, 30000);

  let nextWrongSecret: { child: ChildProcess; output: ReturnType<typeof attachOutput> } | null = null;
  let nextCorrectSecret: { child: ChildProcess; output: ReturnType<typeof attachOutput> } | null = null;

  try {
    const unauthorizedBackend = await requestJson(`${backendBaseUrl}/dev/production-jobs/${fixture.jobId}/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nextStatus: 'IN_PROGRESS' }),
    });
    if (unauthorizedBackend.status !== 401) {
      fail(`Expected backend 401 for missing delegated headers, got ${unauthorizedBackend.status}`);
    }

    const forgedHeaders = buildDelegatedIdentityHeaders({
      userId: adminUser.id,
      email: adminUser.email,
      role: adminUser.role,
      scope: 'production-lifecycle',
    });
    forgedHeaders['x-sanduta-delegated-signature'] = `${forgedHeaders['x-sanduta-delegated-signature']}forged`;

    const forgedBackend = await requestJson(`${backendBaseUrl}/dev/production-jobs/${fixture.jobId}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...forgedHeaders,
      },
      body: JSON.stringify({ nextStatus: 'IN_PROGRESS' }),
    });

    if (forgedBackend.status !== 401) {
      fail(`Expected backend 401 for forged delegated signature, got ${forgedBackend.status}`);
    }
    mandatoryPassed += 1;

    nextWrongSecret = startNext(testDatabaseUrl, `wrong-${delegatedSecret}`);
    await waitForJsonOk(`${nextBaseUrl}/api/auth/csrf`, 'next auth csrf (probe)', nextWrongSecret.child, nextWrongSecret.output, 60000);

    const adminProbeLogin = await loginWithCredentials(nextBaseUrl, adminUser.email, adminUser.password);
    const probeTransition = await requestJson(`${nextBaseUrl}/api/admin/production/${fixture.jobId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      cookieHeader: adminProbeLogin.cookieHeader,
      body: JSON.stringify({ status: 'IN_PROGRESS' }),
    });

    if (![401, 403].includes(probeTransition.status)) {
      fail(`Expected delegated probe failure (401/403) with wrong shared secret, got ${probeTransition.status}`);
    }
    mandatoryPassed += 1;

    await stopProcess(nextWrongSecret.child, 'next auth csrf (probe)');
    nextWrongSecret = null;
    await assertPortFree(nextPort, 'Next.js pilot');

    const validDirectHeaders = buildDelegatedIdentityHeaders({
      userId: adminUser.id,
      email: adminUser.email,
      role: adminUser.role,
      scope: 'production-lifecycle',
    });

    const validBackend = await requestJson(`${backendBaseUrl}/dev/production-jobs/${fixture.jobId}/status`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...validDirectHeaders,
      },
      body: JSON.stringify({ nextStatus: 'IN_PROGRESS' }),
    });

    if (validBackend.status !== 200) {
      fail(`Expected backend 200 for valid delegated identity, got ${validBackend.status}`);
    }
    mandatoryPassed += 1;

    nextCorrectSecret = startNext(testDatabaseUrl, delegatedSecret);
    await waitForJsonOk(`${nextBaseUrl}/api/auth/csrf`, 'next auth csrf', nextCorrectSecret.child, nextCorrectSecret.output, 60000);

    const adminLogin = await loginWithCredentials(nextBaseUrl, adminUser.email, adminUser.password);
    if (!adminLogin.sessionCookieName.toLowerCase().includes('session-token')) {
      fail(`Unexpected NextAuth session cookie name: ${adminLogin.sessionCookieName}`);
    }
    mandatoryPassed += 1;

    const authorizedNext = await requestJson(`${nextBaseUrl}/api/admin/production/${fixture.jobId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      cookieHeader: adminLogin.cookieHeader,
      body: JSON.stringify({ status: 'ON_HOLD' }),
    });

    if (authorizedNext.status !== 200) {
      fail(`Expected authorized Next.js delegated transition 200, got ${authorizedNext.status}. body=${JSON.stringify(authorizedNext.body)}`);
    }

    const statusAfterAdmin = await readJobStatus(fixture.jobId);
    if (statusAfterAdmin !== 'ON_HOLD') {
      fail(`Expected job status ON_HOLD after authorized transition, got ${statusAfterAdmin}`);
    }
    mandatoryPassed += 1;

    const viewerLogin = await loginWithCredentials(nextBaseUrl, viewerUser.email, viewerUser.password);
    mandatoryPassed += 1;

    const statusBeforeViewer = await readJobStatus(fixture.jobId);
    const viewerDenied = await requestJson(`${nextBaseUrl}/api/admin/production/${fixture.jobId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      cookieHeader: viewerLogin.cookieHeader,
      body: JSON.stringify({ status: 'CANCELED' }),
    });

    if (viewerDenied.status !== 403) {
      fail(`Expected viewer denial 403, got ${viewerDenied.status}`);
    }

    const statusAfterViewer = await readJobStatus(fixture.jobId);
    if (statusAfterViewer !== statusBeforeViewer) {
      fail(`Viewer denial must not mutate job status: before=${statusBeforeViewer}, after=${statusAfterViewer}`);
    }
    mandatoryPassed += 1;

    const skipped = mandatoryTotal - mandatoryPassed;
    if (skipped !== 0) {
      fail(`Mandatory production assertions skipped: ${skipped}`);
    }

    console.log('Production lifecycle pilot gate passed.');
    console.log(`Fixture job=${fixture.jobId} order=${fixture.orderId}`);
    console.log(`Mandatory assertions: total=${mandatoryTotal}, passed=${mandatoryPassed}, failed=0, skipped=0`);
    console.log('Verified: authenticated admin transition, authenticated viewer 403 with no mutation, signed delegated identity checks, and actual HTTP delegation path.');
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
