import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { getTestDatabaseUrl } from '../src/test/test-db';

const REQUIRED_TEST_FILES = [
  'src/__tests__/order-pricing-lock-postgres.test.ts',
  'src/__tests__/inventory-concurrency-postgres.test.ts',
  'src/__tests__/purchase-order-receive-postgres.test.ts',
];

const TEST_SERVER_HOST = '127.0.0.1';
const TEST_SERVER_PORT = '5434';
const TEST_DATABASE_NAME = 'sanduta_test';
const TEST_DATABASE_USER = 'sanduta_test_user';

function formatUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const password = parsed.password ? '***' : '';
    if (password) {
      parsed.password = password;
    }
    return parsed.toString();
  } catch {
    return '[invalid-url]';
  }
}

function requireTestDatabaseUrl(): string {
  const rawUrl = process.env.TEST_DATABASE_URL;
  if (!rawUrl) {
    throw new Error([
      'TEST_DATABASE_URL is required for real PostgreSQL verification.',
      `Expected a dedicated loopback test database on ${TEST_SERVER_HOST}:${TEST_SERVER_PORT}/${TEST_DATABASE_NAME}`,
      'The ordinary development database on 5432 is not an allowed verification target.',
      'Set TEST_DATABASE_URL and the native test data directory, then rerun: npm run test:db:verify',
    ].join('\n'));
  }

  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) {
    throw new Error('DATABASE_URL must remain unset for isolated verification; fallback to the application database is forbidden.');
  }

  const value = getTestDatabaseUrl(rawUrl);
  const parsed = new URL(value);

  if (!['localhost', '127.0.0.1'].includes(parsed.hostname)) {
    throw new Error(`TEST_DATABASE_URL host must be localhost or 127.0.0.1; received ${parsed.hostname}.`);
  }

  if ((parsed.port || '5432') !== TEST_SERVER_PORT) {
    throw new Error(`TEST_DATABASE_URL port must be ${TEST_SERVER_PORT}; received ${parsed.port || '5432'}.`);
  }

  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (dbName !== TEST_DATABASE_NAME) {
    throw new Error(`TEST_DATABASE_URL must point to ${TEST_DATABASE_NAME}; received ${dbName}.`);
  }

  if (!parsed.username || !parsed.password) {
    throw new Error('TEST_DATABASE_URL must include a dedicated test username and password.');
  }

  if (decodeURIComponent(parsed.username) !== TEST_DATABASE_USER) {
    throw new Error(`TEST_DATABASE_URL username must be ${TEST_DATABASE_USER}; received ${decodeURIComponent(parsed.username)}.`);
  }

  return value;
}

function verifyNativeTestDatabaseIdentity(url: string): void {
  const parsed = new URL(url);
  const decodedUsername = decodeURIComponent(parsed.username);
  const decodedPassword = decodeURIComponent(parsed.password);
  const psqlPath = process.platform === 'win32' ? 'E:\\Program\\PostgreeSQL\\bin\\psql.exe' : 'psql';
  const result = spawnSync(
    psqlPath,
    [
      '-h', TEST_SERVER_HOST,
      '-p', TEST_SERVER_PORT,
      '-U', decodedUsername,
      '-d', TEST_DATABASE_NAME,
      '-At',
      '-c',
      "SELECT current_database(), current_user, COALESCE(host(inet_server_addr()), '127.0.0.1'), inet_server_port(), sanduta_security.assert_test_cluster_identity();",
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PGPASSWORD: decodedPassword,
      },
      encoding: 'utf8',
      shell: false,
    },
  );

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    const message = (result.stderr || result.stdout || '').trim() || 'Unable to query the isolated PostgreSQL test instance.';
    throw new Error(`Native test database verification failed: ${message}`);
  }

  const output = (result.stdout || '').trim();
  const [databaseName, userName, serverAddress, serverPort, identityConfirmed] = output.split('|');

  if (databaseName !== TEST_DATABASE_NAME) {
    throw new Error(`Connected database mismatch. Expected ${TEST_DATABASE_NAME}, received ${databaseName || '[empty]'}.`);
  }

  if (userName !== decodedUsername) {
    throw new Error(`Connected user mismatch. Expected ${decodedUsername}, received ${userName || '[empty]'}.`);
  }

  if (userName !== TEST_DATABASE_USER) {
    throw new Error(`Connected user mismatch. Expected ${TEST_DATABASE_USER}, received ${userName || '[empty]'}.`);
  }

  if (serverAddress !== TEST_SERVER_HOST) {
    throw new Error(`Connected address mismatch. Expected ${TEST_SERVER_HOST}, received ${serverAddress || '[empty]'}.`);
  }

  if (serverPort !== TEST_SERVER_PORT) {
    throw new Error(`Connected port mismatch. Expected ${TEST_SERVER_PORT}, received ${serverPort || '[empty]'}.`);
  }

  if (identityConfirmed !== 't' && identityConfirmed !== 'true') {
    throw new Error('Restricted SQL identity check failed for the isolated PostgreSQL test cluster.');
  }
}

function runVitestOnce(url: string): number {
  const reportPath = join(process.cwd(), '.db-verify-vitest-report.json');

  const isWindows = process.platform === 'win32';
  const normalizedReportPath = reportPath.replace(/\\/g, '/');
  const normalizedTestFiles = REQUIRED_TEST_FILES.join(' ');

  const result = spawnSync(
    isWindows ? 'cmd.exe' : 'npx',
    isWindows
      ? ['/d', '/s', '/c', `npx vitest run --pool=threads --reporter=json --outputFile ${normalizedReportPath} ${normalizedTestFiles}`]
      : ['vitest', 'run', '--pool=threads', '--reporter=json', '--outputFile', reportPath, ...REQUIRED_TEST_FILES],
    {
      cwd: process.cwd(),
      stdio: 'inherit',
      env: {
        ...process.env,
        TEST_DATABASE_URL: url,
      },
      shell: false,
    },
  );

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    if (existsSync(reportPath)) {
      const report = JSON.parse(readFileSync(reportPath, 'utf8'));
      if (report.numFailedTests || report.numFailedTestSuites || report.numSkippedTests || report.numSkippedTestSuites) {
        throw new Error(
          `Required PostgreSQL integration tests failed or were skipped: failed=${report.numFailedTests}, skipped=${report.numSkippedTests}`,
        );
      }
    }

    return result.status ?? 1;
  }

  if (!existsSync(reportPath)) {
    throw new Error('Vitest JSON report was not generated for the required PostgreSQL verification run.');
  }

  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  const skippedSuites = Number(report.numSkippedTestSuites ?? 0);
  const skippedTests = Number(report.numSkippedTests ?? 0);
  const failedSuites = Number(report.numFailedTestSuites ?? 0);
  const failedTests = Number(report.numFailedTests ?? 0);

  if (skippedSuites > 0 || skippedTests > 0) {
    throw new Error(`The required PostgreSQL verification must not skip tests. Skipped suites=${skippedSuites}, skipped tests=${skippedTests}.`);
  }

  if (failedSuites > 0 || failedTests > 0) {
    throw new Error(`The required PostgreSQL verification failed. Failed suites=${failedSuites}, failed tests=${failedTests}.`);
  }

  try {
    unlinkSync(reportPath);
  } catch {
    // ignore cleanup failure; this is a transient verification artifact only
  }

  return 0;
}

try {
  const url = requireTestDatabaseUrl();
  verifyNativeTestDatabaseIdentity(url);
  console.log(`[db-verify] Starting verified native PostgreSQL verification for ${formatUrlForLog(url)}`);
  const exitCode = runVitestOnce(url);
  process.exit(exitCode);
} catch (error) {
  console.error('\n[db-verify] Real PostgreSQL verification is blocked or failed.');
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
