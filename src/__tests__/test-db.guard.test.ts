import { describe, expect, it } from 'vitest';
import { getTestDatabaseUrl } from '@/test/test-db';

describe('TEST_DATABASE_URL guard', () => {
  it('throws when TEST_DATABASE_URL is missing', () => {
    expect(() => getTestDatabaseUrl(undefined)).toThrow(/TEST_DATABASE_URL.*required/i);
  });

  it('throws when the URL is invalid', () => {
    expect(() => getTestDatabaseUrl('not-a-valid-url')).toThrow(/valid PostgreSQL URL/i);
  });

  it('throws when the database name does not follow the test naming convention', () => {
    expect(() => getTestDatabaseUrl('postgresql://postgres:password@localhost:5432/sanduta')).toThrow(/test database/i);
  });

  it('throws when the URL points to a forbidden database', () => {
    expect(() => getTestDatabaseUrl('postgresql://postgres:password@localhost:5432/sanduta_prod')).toThrow(/forbidden|not allowed/i);
  });

  it('accepts a dedicated PostgreSQL test database URL', () => {
    const url = 'postgresql://postgres:password@localhost:5432/sanduta_test';
    expect(getTestDatabaseUrl(url)).toBe(url);
  });
});
