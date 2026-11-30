const FORBIDDEN_DATABASE_NAMES = new Set([
  'sanduta',
  'sanduta_dev',
  'sanduta_development',
  'sanduta_prod',
  'sanduta_production',
  'dev',
  'development',
  'prod',
  'production',
  'postgres',
  'template0',
  'template1',
]);

const TEST_DATABASE_PATTERN = /(?:^|[_-])(test|tests|integration)(?:[_-]|$)/i;

export function sanitizeDatabaseUrlForLogging(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.password) {
      parsed.password = '***';
    }
    return parsed.toString();
  } catch {
    return '[invalid-url]';
  }
}

export function validateTestDatabaseUrl(rawUrl?: string): string {
  const value = rawUrl?.trim();

  if (!value) {
    throw new Error('TEST_DATABASE_URL is required for PostgreSQL integration tests.');
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('TEST_DATABASE_URL must be a valid PostgreSQL URL, for example: postgresql://user:password@host:5432/sanduta_test');
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('TEST_DATABASE_URL must use the PostgreSQL protocol (postgresql:// or postgres://).');
  }

  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));

  if (!databaseName) {
    throw new Error('TEST_DATABASE_URL must include a database name.');
  }

  const normalizedDatabaseName = databaseName.toLowerCase();

  if (FORBIDDEN_DATABASE_NAMES.has(normalizedDatabaseName)) {
    throw new Error(`TEST_DATABASE_URL points to a forbidden database name: ${databaseName}. Use a dedicated test database such as sanduta_test.`);
  }

  if (
    normalizedDatabaseName === 'sanduta' ||
    normalizedDatabaseName === 'sanduta_dev' ||
    normalizedDatabaseName === 'sanduta_development' ||
    normalizedDatabaseName === 'sanduta_prod' ||
    normalizedDatabaseName === 'sanduta_production'
  ) {
    throw new Error(`TEST_DATABASE_URL points to a production/development database and is not allowed: ${databaseName}.`);
  }

  if (!TEST_DATABASE_PATTERN.test(normalizedDatabaseName)) {
    throw new Error('TEST_DATABASE_URL must point to a dedicated test database name (for example: sanduta_test or sanduta_integration).');
  }

  return value;
}

export function getTestDatabaseUrl(rawUrl?: string): string {
  return validateTestDatabaseUrl(rawUrl);
}

export function getTestDatabaseConfig(rawUrl?: string): {
  url: string;
  databaseName: string;
  host: string;
  port: string;
  username: string;
} {
  const url = getTestDatabaseUrl(rawUrl);
  const parsed = new URL(url);

  return {
    url,
    databaseName: decodeURIComponent(parsed.pathname.replace(/^\/+/, '')),
    host: parsed.hostname,
    port: parsed.port || '5432',
    username: decodeURIComponent(parsed.username || 'postgres'),
  };
}
