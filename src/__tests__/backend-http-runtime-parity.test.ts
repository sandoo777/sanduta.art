import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { createIntegrationPrismaClient } from '@/test/integration-prisma';
import { getTestDatabaseConfig } from '@/test/test-db';

type OpenApiDocument = {
  paths: Record<string, { get?: { operationId?: string } }>;
  components?: {
    schemas?: Record<string, { required?: string[] }>;
  };
};

const openApiPath = path.join(process.cwd(), 'sanduta_art_architecture_rules', 'contracts', 'openapi.json');
const backendEntry = path.join(process.cwd(), 'backend', 'dist', 'backend', 'src', 'main.js');
const backendAliasPreload = path.join(process.cwd(), 'scripts', 'register-dist-alias.js');
const describeIfDatabase = process.env.TEST_DATABASE_URL ? describe : describe.skip;

type FixtureProduct = {
  id: string;
  slug: string;
  name: string;
};

type HttpJsonResponse = {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Record<string, unknown>;
};

function normalizeInetAddress(host: string | null | undefined): string {
  if (!host) {
    return '';
  }

  return host.split('/')[0] ?? host;
}

async function waitForHttpReady(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const response = await requestJson(`${baseUrl}/health`);
      if (response.status === 200) {
        return;
      }
    } catch {
      // keep polling until timeout
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Backend HTTP endpoint did not become ready within ${timeoutMs}ms`);
}

function collectProcessOutput(child: ChildProcess): {
  readStdout: () => string;
  readStderr: () => string;
} {
  let stdout = '';
  let stderr = '';

  child.stdout?.on('data', (chunk) => {
    stdout += String(chunk);
  });

  child.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });

  return {
    readStdout: () => stdout,
    readStderr: () => stderr,
  };
}

async function requestJson(url: string): Promise<HttpJsonResponse> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let raw = '';

      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        raw += chunk;
      });

      res.on('end', () => {
        try {
          const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: parsed,
          });
        } catch (error) {
          reject(error);
        }
      });
    });

    req.on('error', reject);
  });
}

describeIfDatabase('NestJS independent HTTP runtime and configurator parity pilot', () => {
  const port = randomInt(4200, 4900);
  const host = '127.0.0.1';
  const baseUrl = `http://${host}:${port}`;

  let testClient: ReturnType<typeof createIntegrationPrismaClient>;
  let processRef: ChildProcess | undefined;
  let fixtureIdentifier = '';
  let fixtureRecord: FixtureProduct | null = null;
  let processOutput: ReturnType<typeof collectProcessOutput> | null = null;
  let previousDatabaseUrl: string | undefined;

  async function verifySandboxIdentity() {
    const cfg = getTestDatabaseConfig(process.env.TEST_DATABASE_URL);

    expect(cfg.host).toBe('127.0.0.1');
    expect(cfg.port).toBe('5434');
    expect(cfg.databaseName).toBe('sanduta_test');

    const identityRows = await testClient.pool.query<{
      current_database: string;
      current_user: string;
      inet_server_addr: string | null;
      inet_server_port: number | null;
    }>(
      'SELECT current_database() AS current_database, current_user AS current_user, inet_server_addr()::text AS inet_server_addr, inet_server_port() AS inet_server_port'
    );

    expect(identityRows.rows[0]?.current_database).toBe('sanduta_test');
    expect(normalizeInetAddress(identityRows.rows[0]?.inet_server_addr)).toBe('127.0.0.1');
    expect(String(identityRows.rows[0]?.inet_server_port ?? '')).toBe('5434');
  }

  async function findEligibleFixture(identifierFromEnv?: string): Promise<FixtureProduct> {
    const record = await testClient.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');

      if (identifierFromEnv) {
        return tx.product.findFirst({
          where: {
            active: true,
            pricing: { not: Prisma.JsonNull },
            OR: [{ id: identifierFromEnv }, { slug: identifierFromEnv }],
          },
          select: {
            id: true,
            slug: true,
            name: true,
          },
        });
      }

      return tx.product.findFirst({
        where: {
          active: true,
          pricing: { not: Prisma.JsonNull },
        },
        orderBy: {
          updatedAt: 'desc',
        },
        select: {
          id: true,
          slug: true,
          name: true,
        },
      });
    });

    if (!record) {
      if (identifierFromEnv) {
        throw new Error(`Configured fixture identifier is not eligible (active + pricing required): ${identifierFromEnv}`);
      }

      throw new Error(
        'ARCH-020B blocked: no eligible Product fixture found in isolated sandbox DB (active=true and pricing != null).',
      );
    }

    return record;
  }

  beforeAll(async () => {
    testClient = createIntegrationPrismaClient();
    await verifySandboxIdentity();

    fixtureRecord = await findEligibleFixture(process.env.ARCH020_PRODUCT_IDENTIFIER);
    fixtureIdentifier = fixtureRecord.id;

    previousDatabaseUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

    if (process.env.ARCH020_SKIP_BACKEND_BUILD !== '1') {
      const buildCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
      const build = spawnSync(buildCommand, ['run', 'backend:build'], {
        cwd: process.cwd(),
        encoding: 'utf8',
        shell: false,
        env: { ...process.env },
      });

      if (build.status !== 0) {
        throw new Error(`backend:build failed: ${build.stderr || build.stdout}`);
      }
    }

    processRef = spawn('node', ['-r', backendAliasPreload, backendEntry], {
      cwd: process.cwd(),
      shell: false,
      env: {
        ...process.env,
        NODE_ENV: 'development',
        BACKEND_HOST: host,
        BACKEND_PORT: String(port),
        DATABASE_URL: process.env.TEST_DATABASE_URL,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    processOutput = collectProcessOutput(processRef);

    await new Promise<void>((resolve, reject) => {
      processRef?.once('error', reject);
      resolve();
    });

    if (processRef.exitCode !== null) {
      throw new Error(
        `Backend process exited before readiness check (code=${processRef.exitCode}). stderr=${processOutput.readStderr()}`,
      );
    }

    try {
      await waitForHttpReady(baseUrl);
    } catch (error) {
      const stdout = processOutput?.readStdout() ?? '';
      const stderr = processOutput?.readStderr() ?? '';
      throw new Error(
        `${error instanceof Error ? error.message : String(error)}\nbackend stdout:\n${stdout}\nbackend stderr:\n${stderr}`,
      );
    }
  }, 30000);

  afterAll(async () => {
    if (processRef && !processRef.killed) {
      processRef.kill('SIGTERM');
    }

    if (testClient) {
      await testClient.close();
    }

    if (previousDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = previousDatabaseUrl;
    }
  });

  it('serves /health over real localhost HTTP', async () => {
    const response = await requestJson(`${baseUrl}/health`);
    expect(response.status).toBe(200);

    const body = response.body;
    expect(body.ok).toBe(true);
    expect(body.service).toBe('sanduta-art-backend');
    expect(typeof body.timestamp).toBe('string');
    expect(typeof body.uptimeSeconds).toBe('number');
    expect(body).not.toHaveProperty('DATABASE_URL');
  });

  it('returns configurator success payload over HTTP and keeps numeric serialization', async () => {
    const response = await requestJson(`${baseUrl}/dev/products/${fixtureIdentifier}/configurator`);
    expect(response.status).toBe(200);
    expect(String(response.headers['content-type'] ?? '')).toMatch(/application\/json/i);

    const body = response.body;
    expect(body.id).toBe(fixtureIdentifier);
    expect(typeof (body.pricing as Record<string, unknown>).basePrice).toBe('number');
    expect(Array.isArray(body.options)).toBe(true);
    expect(Array.isArray(body.materials)).toBe(true);
    expect(Array.isArray(body.printMethods)).toBe(true);
    expect(Array.isArray(body.finishing)).toBe(true);

    const doc = JSON.parse(readFileSync(openApiPath, 'utf8')) as OpenApiDocument;
    expect(doc.paths['/api/products/{id}/configurator']?.get?.operationId).toBe('getProductConfigurator');

    const required = doc.components?.schemas?.ProductConfiguratorProduct?.required ?? [];
    for (const field of required) {
      expect(body).toHaveProperty(field);
    }
  });

  it('keeps route-level parity between Next.js adapter and NestJS adapter for the same fixture', async () => {
    const nestResponse = await requestJson(`${baseUrl}/dev/products/${fixtureIdentifier}/configurator`);
    expect(nestResponse.status).toBe(200);
    const nestBody = nestResponse.body;

    const { GET } = await import('@/app/api/products/[id]/configurator/route');
    const nextResponse = await GET(
      new NextRequest(`http://127.0.0.1:3000/api/products/${fixtureIdentifier}/configurator`),
      { params: Promise.resolve({ id: fixtureIdentifier }) } as never,
    );

    expect(nextResponse.status).toBe(200);
    const nextBody = (await nextResponse.json()) as Record<string, unknown>;

    expect(nextBody.id).toBe(nestBody.id);
    expect(nextBody.slug).toBe(nestBody.slug);
    expect(nextBody.name).toBe(nestBody.name);
    expect(nextBody.pricing).toEqual(nestBody.pricing);
    expect(nextBody.defaults).toEqual(nestBody.defaults);
    expect(nextBody.options).toEqual(nestBody.options);
    expect(nextBody.materials).toEqual(nestBody.materials);
    expect(nextBody.printMethods).toEqual(nestBody.printMethods);
    expect(nextBody.finishing).toEqual(nestBody.finishing);
  });

  it('returns 404 for missing product over HTTP', async () => {
    const response = await requestJson(`${baseUrl}/dev/products/arch20-missing-id/configurator`);
    expect(response.status).toBe(404);

    const body = response.body;
    expect(String(body.error ?? body.message ?? '')).toMatch(/nu a fost găsit|not/i);
  });
});
