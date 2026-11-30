import * as childProcess from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { getTestDatabaseUrl } from '../src/test/test-db';

const TEST_DATABASE_HOST = 'localhost';
const TEST_DATABASE_PORT = '5434';
const TEST_DATABASE_NAME = 'sanduta_test';

export function describeTestDatabaseMigrationTarget(rawUrl?: string): string {
  const value = validatePrismaTestDatabaseMigrationUrl(rawUrl);
  const parsed = new URL(value);
  const name = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  return `${parsed.hostname}:${parsed.port || '5432'}/${name}`;
}

export function validatePrismaTestDatabaseMigrationUrl(rawUrl?: string): string {
  const value = (rawUrl ?? process.env.TEST_DATABASE_URL ?? '').trim();

  if (!value) {
    throw new Error('TEST_DATABASE_URL is required before running Prisma migrations against the isolated test database.');
  }

  const url = getTestDatabaseUrl(value);
  const parsed = new URL(url);

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('TEST_DATABASE_URL must use the PostgreSQL protocol (postgresql:// or postgres://).');
  }

  if (!parsed.hostname || parsed.hostname.toLowerCase() !== TEST_DATABASE_HOST) {
    throw new Error(`TEST_DATABASE_URL host must be ${TEST_DATABASE_HOST}.`);
  }

  const port = parsed.port || '5432';
  if (port !== TEST_DATABASE_PORT) {
    throw new Error(`TEST_DATABASE_URL port must be ${TEST_DATABASE_PORT}.`);
  }

  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (databaseName !== TEST_DATABASE_NAME) {
    throw new Error(`TEST_DATABASE_URL database name must be ${TEST_DATABASE_NAME}.`);
  }

  if (!parsed.username || !parsed.password) {
    throw new Error('TEST_DATABASE_URL must include both username and password for the isolated PostgreSQL test database.');
  }

  return url;
}

export function executePrismaTestMigrate(rawUrl: string | undefined, spawnImpl: typeof childProcess.spawnSync = childProcess.spawnSync): number {
  const validatedUrl = validatePrismaTestDatabaseMigrationUrl(rawUrl);
  const npxCommand = process.platform === 'win32' ? 'npx.cmd' : 'npx';

  const result = spawnImpl(npxCommand, ['prisma', 'migrate', 'deploy'], {
    env: {
      ...process.env,
      DATABASE_URL: validatedUrl,
    },
    stdio: 'inherit',
    shell: false,
  });

  if (result.error) {
    throw result.error;
  }

  if (typeof result.status === 'number') {
    return result.status;
  }

  return 1;
}

export function runPrismaTestMigrate(rawUrl?: string): number {
  return executePrismaTestMigrate(rawUrl, childProcess.spawnSync);
}

function isDirectExecution(): boolean {
  try {
    if (!process.argv[1]) {
      return false;
    }
    return import.meta.url === pathToFileURL(process.argv[1]).href;
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  try {
    const validatedUrl = validatePrismaTestDatabaseMigrationUrl();
    console.log(`[Prisma test migrate] Starting migration for ${describeTestDatabaseMigrationTarget(validatedUrl)}`);
    const exitCode = runPrismaTestMigrate(validatedUrl);
    if (exitCode !== 0) {
      process.exit(exitCode);
    }
  } catch (error) {
    console.error('Prisma test migration failed.');
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
