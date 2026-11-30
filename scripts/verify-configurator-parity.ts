import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { getTestDatabaseUrl, sanitizeDatabaseUrlForLogging } from '../src/test/test-db';

type FixtureRow = {
  id: string;
  slug: string;
  name: string;
};

type IdentityRow = {
  current_database: string;
  current_user: string;
  inet_server_addr: string | null;
  inet_server_port: number | null;
};

type OwnedFixture = {
  categoryId: string;
  productId: string;
  fixtureSlug: string;
  fixtureName: string;
};

const REQUIRED_TEST_FILES = ['src/__tests__/backend-http-runtime-parity.test.ts'];
const EXPECTED_HOST = '127.0.0.1';
const EXPECTED_PORT = '5434';
const EXPECTED_DB = 'sanduta_test';

function normalizeInetAddress(host: string | null | undefined): string {
  if (!host) {
    return '';
  }

  return host.split('/')[0] ?? host;
}

function requireIsolatedTestDatabaseUrl(): string {
  const rawUrl = process.env.TEST_DATABASE_URL;

  if (!rawUrl) {
    throw new Error(
      [
        'TEST_DATABASE_URL is required for ARCH-020B parity verification.',
        `Expected isolated sandbox target: ${EXPECTED_HOST}:${EXPECTED_PORT}/${EXPECTED_DB}.`,
      ].join('\n'),
    );
  }

  const url = getTestDatabaseUrl(rawUrl);
  const parsed = new URL(url);

  if (parsed.hostname !== EXPECTED_HOST) {
    throw new Error(`TEST_DATABASE_URL host must be ${EXPECTED_HOST}; received ${parsed.hostname}.`);
  }

  if ((parsed.port || '5432') !== EXPECTED_PORT) {
    throw new Error(`TEST_DATABASE_URL port must be ${EXPECTED_PORT}; received ${parsed.port || '5432'}.`);
  }

  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (dbName !== EXPECTED_DB) {
    throw new Error(`TEST_DATABASE_URL database must be ${EXPECTED_DB}; received ${dbName}.`);
  }

  return url;
}

async function verifyIdentityAndFindFixture(url: string): Promise<{ fixtureId: string; fixtureSlug: string; fixtureName: string } | null> {
  const pool = new Pool({
    connectionString: url,
    max: 2,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 5000,
  });

  const client = await pool.connect();

  try {
    const identity = await client.query<IdentityRow>(
      'SELECT current_database() AS current_database, current_user AS current_user, inet_server_addr()::text AS inet_server_addr, inet_server_port() AS inet_server_port',
    );

    const row = identity.rows[0];
    if (!row) {
      throw new Error('Unable to verify database identity: empty identity response.');
    }

    if (row.current_database !== EXPECTED_DB) {
      throw new Error(`Connected database mismatch: expected ${EXPECTED_DB}, received ${row.current_database}.`);
    }

    const normalizedHost = normalizeInetAddress(row.inet_server_addr);
    if (normalizedHost !== EXPECTED_HOST) {
      throw new Error(`Connected host mismatch: expected ${EXPECTED_HOST}, received ${row.inet_server_addr ?? '[null]'}.`);
    }

    if (String(row.inet_server_port ?? '') !== EXPECTED_PORT) {
      throw new Error(`Connected port mismatch: expected ${EXPECTED_PORT}, received ${String(row.inet_server_port ?? '') || '[null]'}.`);
    }

    await client.query('BEGIN READ ONLY');
    const fixture = await client.query<FixtureRow>(
      'SELECT id, slug, name FROM products WHERE active = true AND pricing IS NOT NULL ORDER BY "updatedAt" DESC NULLS LAST LIMIT 1',
    );
    await client.query('COMMIT');

    const candidate = fixture.rows[0];
    if (!candidate) {
      return null;
    }

    return {
      fixtureId: candidate.id,
      fixtureSlug: candidate.slug,
      fixtureName: candidate.name,
    };
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failure for read-only transaction
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

async function createOwnedFixture(url: string): Promise<OwnedFixture> {
  const pool = new Pool({
    connectionString: url,
    max: 2,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 5000,
  });

  const prisma = new PrismaClient({
    adapter: new PrismaPg(pool),
    log: ['error'],
  });

  try {
    const ts = Date.now();
    const fixtureSlug = `arch020c-product-${ts}`;
    const fixtureName = `ARCH020C Product ${ts}`;

    const category = await prisma.category.create({
      data: {
        name: `ARCH020C Category ${ts}`,
        slug: `arch020c-category-${ts}`,
        active: true,
      },
    });

    const product = await prisma.product.create({
      data: {
        name: fixtureName,
        slug: fixtureSlug,
        categoryId: category.id,
        active: true,
        price: 12.5,
        pricing: {
          type: 'fixed',
          basePrice: 12.5,
          priceBreaks: [{ minQuantity: 1, maxQuantity: null, pricePerUnit: 12.5 }],
        },
        options: [
          {
            id: 'arch020c-finish',
            name: 'Finish',
            type: 'dropdown',
            required: true,
            values: [{ label: 'Matte', value: 'matte', priceModifier: 0 }],
            rules: [],
          },
        ],
      },
    });

    return {
      categoryId: category.id,
      productId: product.id,
      fixtureSlug,
      fixtureName,
    };
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

async function cleanupOwnedFixture(url: string, owned: OwnedFixture): Promise<void> {
  const pool = new Pool({
    connectionString: url,
    max: 2,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 5000,
  });

  const prisma = new PrismaClient({
    adapter: new PrismaPg(pool),
    log: ['error'],
  });

  try {
    await prisma.product.delete({ where: { id: owned.productId } });
    await prisma.category.delete({ where: { id: owned.categoryId } });
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

function runMandatoryParityTests(testDatabaseUrl: string, fixtureIdentifier: string): void {
  const reportPath = path.join(process.cwd(), '.arch020b-parity-report.json');
  const isWindows = process.platform === 'win32';
  const normalizedReportPath = reportPath.replace(/\\/g, '/');

  const result = spawnSync(
    isWindows ? 'cmd.exe' : 'npx',
    isWindows
      ? ['/d', '/s', '/c', `npx vitest run --reporter=default --reporter=json --outputFile ${normalizedReportPath} ${REQUIRED_TEST_FILES.join(' ')}`]
      : ['vitest', 'run', '--reporter=default', '--reporter=json', '--outputFile', reportPath, ...REQUIRED_TEST_FILES],
    {
      cwd: process.cwd(),
      stdio: 'inherit',
      shell: false,
      env: {
        ...process.env,
        TEST_DATABASE_URL: testDatabaseUrl,
        ARCH020_PRODUCT_IDENTIFIER: fixtureIdentifier,
        ARCH020_SKIP_BACKEND_BUILD: '1',
      },
    },
  );

  if (result.error) {
    throw result.error;
  }

  if (!existsSync(reportPath)) {
    throw new Error('Mandatory parity test report was not generated.');
  }

  const report = JSON.parse(readFileSync(reportPath, 'utf8')) as {
    numTotalTestSuites?: number;
    numPassedTestSuites?: number;
    numFailedTestSuites?: number;
    numSkippedTestSuites?: number;
    numTotalTests?: number;
    numPassedTests?: number;
    numFailedTests?: number;
    numSkippedTests?: number;
  };

  const skippedSuites = Number(report.numSkippedTestSuites ?? 0);
  const skippedTests = Number(report.numSkippedTests ?? 0);
  const failedSuites = Number(report.numFailedTestSuites ?? 0);
  const failedTests = Number(report.numFailedTests ?? 0);
  const passedTests = Number(report.numPassedTests ?? 0);

  try {
    unlinkSync(reportPath);
  } catch {
    // ignore report cleanup failure
  }

  if (result.status !== 0) {
    throw new Error(`Mandatory parity tests failed with exit code ${result.status ?? 1}.`);
  }

  if (skippedSuites > 0 || skippedTests > 0) {
    throw new Error(
      `Mandatory parity gate must not skip tests. Skipped suites=${skippedSuites}, skipped tests=${skippedTests}.`,
    );
  }

  if (failedSuites > 0 || failedTests > 0) {
    throw new Error(
      `Mandatory parity gate failed. Failed suites=${failedSuites}, failed tests=${failedTests}.`,
    );
  }

  if (passedTests <= 0) {
    throw new Error('Mandatory parity gate did not execute any passing test.');
  }
}

function ensureBackendBuild(): void {
  const isWindows = process.platform === 'win32';
  const result = spawnSync(
    isWindows ? 'cmd.exe' : 'npm',
    isWindows
      ? ['/d', '/s', '/c', 'npm run backend:build']
      : ['run', 'backend:build'],
    {
      cwd: process.cwd(),
      stdio: 'inherit',
      shell: false,
      env: { ...process.env },
    },
  );

  if (result.error) {
    throw result.error;
  }

  if ((result.status ?? 1) !== 0) {
    throw new Error(`backend:build failed with exit code ${result.status ?? 1} during parity gate preflight.`);
  }
}

async function main() {
  const url = requireIsolatedTestDatabaseUrl();
  let ownedFixture: OwnedFixture | null = null;

  let fixture = await verifyIdentityAndFindFixture(url);
  if (!fixture) {
    ownedFixture = await createOwnedFixture(url);
    fixture = {
      fixtureId: ownedFixture.productId,
      fixtureSlug: ownedFixture.fixtureSlug,
      fixtureName: ownedFixture.fixtureName,
    };
    console.log(`[arch020b] Created deterministic test-owned fixture: ${fixture.fixtureSlug}`);
  }

  try {
    console.log(`[arch020b] Verified sandbox target: ${sanitizeDatabaseUrlForLogging(url)}`);
    console.log(`[arch020b] Using eligible fixture: id=${fixture.fixtureId}, slug=${fixture.fixtureSlug}, name=${fixture.fixtureName}`);

    ensureBackendBuild();
    runMandatoryParityTests(url, fixture.fixtureId);
    console.log('[arch020b] Mandatory parity verification completed successfully.');
  } finally {
    if (ownedFixture) {
      await cleanupOwnedFixture(url, ownedFixture);
      console.log(`[arch020b] Cleaned up test-owned fixture: ${ownedFixture.fixtureSlug}`);
    }
  }
}

main().catch((error) => {
  console.error('\n[arch020b] Product Configurator parity verification failed or blocked.');
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
