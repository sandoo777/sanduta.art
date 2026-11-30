import { describe, expect, it } from 'vitest';
import { createIntegrationPrismaClient, describeTestDatabaseUrl } from '@/test/integration-prisma';
import { getTestDatabaseUrl } from '@/test/test-db';

describe('integration Prisma client guard', () => {
  it('uses TEST_DATABASE_URL explicitly and refuses missing config', () => {
    expect(() => getTestDatabaseUrl(undefined)).toThrow(/TEST_DATABASE_URL.*required/i);
    expect(() => createIntegrationPrismaClient(undefined)).toThrow(/TEST_DATABASE_URL.*required/i);
  });

  it('does not leak secrets in logs', () => {
    const value = 'postgresql://user:super-secret@localhost:5432/sanduta_test';
    const message = describeTestDatabaseUrl(value);
    expect(message).toContain('***');
    expect(message).not.toContain('super-secret');
  });

  it('accepts a valid dedicated test URL and preserves it', () => {
    const value = 'postgresql://postgres:password@localhost:5432/sanduta_test';
    expect(getTestDatabaseUrl(value)).toBe(value);
  });
});
