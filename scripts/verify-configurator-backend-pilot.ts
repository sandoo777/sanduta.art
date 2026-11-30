import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { Prisma } from '@prisma/client';
import { NextRequest } from 'next/server';
import { getTestDatabaseConfig } from '@/test/test-db';
import { createIntegrationPrismaClient } from '@/test/integration-prisma';
import { GET } from '@/app/api/products/[id]/configurator/route';

const backendEntry = path.join(process.cwd(), 'backend', 'dist', 'backend', 'src', 'main.js');
const port = 4111;
const host = '127.0.0.1';
const baseUrl = `http://${host}:${port}`;

async function requestJson(url: string): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        raw += chunk;
      });
      res.on('end', () => {
        try {
          resolve({
            status: res.statusCode ?? 0,
            body: raw ? JSON.parse(raw) : {},
          });
        } catch (error) {
          reject(error);
        }
      });
    });

    req.on('error', reject);
  });
}

async function waitForHealth(timeoutMs = 20000): Promise<void> {
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    try {
      const response = await requestJson(`${baseUrl}/health`);
      if (response.status === 200) {
        return;
      }
    } catch {
      // retry until timeout
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error('NestJS backend did not become ready in time.');
}

async function findFixture(): Promise<{ id: string; slug: string }> {
  const client = createIntegrationPrismaClient();
  try {
    const product = await client.prisma.product.findFirst({
      where: {
        active: true,
        pricing: { not: Prisma.JsonNull },
      },
      select: {
        id: true,
        slug: true,
      },
      orderBy: { updatedAt: 'desc' },
    });

    if (!product) {
      throw new Error('No eligible Product fixture was found in the isolated test database.');
    }

    return product;
  } finally {
    await client.close();
  }
}

async function main() {
  const rawDb = process.env.TEST_DATABASE_URL;
  if (!rawDb) {
    throw new Error('TEST_DATABASE_URL is required for the Product Configurator backend pilot.');
  }

  const cfg = getTestDatabaseConfig(rawDb);
  if (cfg.host !== '127.0.0.1' || cfg.port !== '5434' || cfg.databaseName !== 'sanduta_test') {
    throw new Error(`Unsafe test database: ${cfg.host}:${cfg.port}/${cfg.databaseName}`);
  }

  const build = spawnSync('npm', ['run', 'backend:build'], {
    cwd: process.cwd(),
    stdio: 'inherit',
    env: { ...process.env },
  });

  if (build.status !== 0) {
    throw new Error('backend:build failed before the pilot check.');
  }

  const child = spawn('node', [backendEntry], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      BACKEND_HOST: host,
      BACKEND_PORT: String(port),
      DATABASE_URL: rawDb,
    },
  });

  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (chunk) => {
    stdout += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });

  try {
    await waitForHealth();

    const fixture = await findFixture();
    const originalFlag = process.env.PRODUCT_CONFIGURATOR_BACKEND_DELEGATION;
    const originalBaseUrl = process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL;

    try {
      process.env.PRODUCT_CONFIGURATOR_BACKEND_DELEGATION = '0';
      process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL = baseUrl;
      const offResponse = await GET(
        new NextRequest(`http://localhost/api/products/${fixture.id}/configurator`),
        { params: Promise.resolve({ id: fixture.id }) } as never,
      );

      if (offResponse.status !== 200) {
        throw new Error(`Flag OFF path returned ${offResponse.status}`);
      }

      process.env.PRODUCT_CONFIGURATOR_BACKEND_DELEGATION = '1';
      const onResponse = await GET(
        new NextRequest(`http://localhost/api/products/${fixture.id}/configurator`),
        { params: Promise.resolve({ id: fixture.id }) } as never,
      );

      if (onResponse.status !== 200) {
        throw new Error(`Flag ON path returned ${onResponse.status}`);
      }

      const onBody = await onResponse.json();
      if (onBody.id !== fixture.id) {
        throw new Error('Flag ON path did not return the expected product payload.');
      }

      process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL = 'http://127.0.0.1:65535';
      const unavailableResponse = await GET(
        new NextRequest(`http://localhost/api/products/${fixture.id}/configurator`),
        { params: Promise.resolve({ id: fixture.id }) } as never,
      );

      if (unavailableResponse.status !== 503) {
        throw new Error(`Expected 503 for backend unavailability, got ${unavailableResponse.status}.`);
      }

      console.log('Product Configurator backend pilot gate passed.');
      console.log(`Verified fixture: ${fixture.id} / ${fixture.slug}`);
      process.exitCode = 0;
    } finally {
      if (originalFlag === undefined) {
        delete process.env.PRODUCT_CONFIGURATOR_BACKEND_DELEGATION;
      } else {
        process.env.PRODUCT_CONFIGURATOR_BACKEND_DELEGATION = originalFlag;
      }

      if (originalBaseUrl === undefined) {
        delete process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL;
      } else {
        process.env.PRODUCT_CONFIGURATOR_BACKEND_BASE_URL = originalBaseUrl;
      }
    }
  } finally {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
    if (stdout || stderr) {
      console.log(stdout.trim());
      console.error(stderr.trim());
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
