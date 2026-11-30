import { beforeEach, describe, expect, it, vi } from 'vitest';
import { executePrismaTestMigrate, runPrismaTestMigrate, validatePrismaTestDatabaseMigrationUrl } from '../../scripts/prisma-test-migrate';

describe('Prisma test migration URL guard', () => {
  const validUrl = 'postgresql://postgres:password@localhost:5434/sanduta_test';

  beforeEach(() => {
    delete process.env.TEST_DATABASE_URL;
    delete process.env.DATABASE_URL;
  });

  it('throws when TEST_DATABASE_URL is missing', () => {
    expect(() => validatePrismaTestDatabaseMigrationUrl(undefined)).toThrow(/TEST_DATABASE_URL.*required/i);
  });

  it('throws when the URL is invalid', () => {
    expect(() => validatePrismaTestDatabaseMigrationUrl('not-a-valid-url')).toThrow(/valid PostgreSQL URL/i);
  });

  it('throws when the protocol is incorrect', () => {
    expect(() => validatePrismaTestDatabaseMigrationUrl('https://postgres:password@localhost:5434/sanduta_test')).toThrow(/PostgreSQL protocol/i);
  });

  it('throws when the hostname is incorrect', () => {
    expect(() => validatePrismaTestDatabaseMigrationUrl('postgresql://postgres:password@127.0.0.1:5434/sanduta_test')).toThrow(/localhost/i);
  });

  it('throws when the port is incorrect', () => {
    expect(() => validatePrismaTestDatabaseMigrationUrl('postgresql://postgres:password@localhost:5433/sanduta_test')).toThrow(/5434/i);
  });

  it('throws when the database name is different from sanduta_test', () => {
    expect(() => validatePrismaTestDatabaseMigrationUrl('postgresql://postgres:password@localhost:5434/sanduta')).toThrow(/sanduta_test/i);
  });

  it('throws when credentials are missing', () => {
    expect(() => validatePrismaTestDatabaseMigrationUrl('postgresql://@localhost:5434/sanduta_test')).toThrow(/username.*password|credentials/i);
    expect(() => validatePrismaTestDatabaseMigrationUrl('postgresql://postgres@localhost:5434/sanduta_test')).toThrow(/password/i);
  });

  it('accepts a valid isolated test database URL', () => {
    expect(validatePrismaTestDatabaseMigrationUrl(validUrl)).toBe(validUrl);
  });

  it('fails before spawnSync when the URL is invalid', () => {
    const spawnMock = vi.fn();
    expect(() => executePrismaTestMigrate('not-a-valid-url', spawnMock)).toThrow(/valid PostgreSQL URL/i);
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('overrides the child process DATABASE_URL to the validated test URL', () => {
    process.env.TEST_DATABASE_URL = validUrl;
    process.env.DATABASE_URL = 'postgresql://postgres:wrong-password@localhost:5432/sanduta';
    const spawnMock = vi.fn().mockReturnValue({ status: 0, error: undefined } as any);

    const exitCode = executePrismaTestMigrate(undefined, spawnMock);

    expect(exitCode).toBe(0);
    expect(spawnMock).toHaveBeenCalledTimes(1);
    const [, args, options] = spawnMock.mock.calls[0];
    expect(args).toEqual(['prisma', 'migrate', 'deploy']);
    expect(options).toMatchObject({ shell: false, stdio: 'inherit' });
    expect((options as any).env.DATABASE_URL).toBe(validUrl);
    expect((options as any).env.DATABASE_URL).not.toBe(process.env.DATABASE_URL);
  });

  it('uses separate arguments and shell: false for the child process', () => {
    const spawnMock = vi.fn().mockReturnValue({ status: 0, error: undefined } as any);

    executePrismaTestMigrate(validUrl, spawnMock);

    const expectedCommand = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    expect(spawnMock).toHaveBeenCalledWith(expectedCommand, ['prisma', 'migrate', 'deploy'], expect.objectContaining({ shell: false }));
  });

  it('propagates a successful exit code', () => {
    const spawnMock = vi.fn().mockReturnValue({ status: 0, error: undefined } as any);

    expect(executePrismaTestMigrate(validUrl, spawnMock)).toBe(0);
  });

  it('propagates a non-zero Prisma exit code', () => {
    const spawnMock = vi.fn().mockReturnValue({ status: 7, error: undefined } as any);

    expect(executePrismaTestMigrate(validUrl, spawnMock)).toBe(7);
  });

  it('throws when spawnSync returns an error', () => {
    const error = new Error('spawn failed');
    const spawnMock = vi.fn().mockReturnValue({ status: null, error } as any);

    expect(() => executePrismaTestMigrate(validUrl, spawnMock)).toThrow(error);
  });

  it('fails when status is missing or null', () => {
    const spawnMock = vi.fn().mockReturnValue({ status: null, error: undefined } as any);

    expect(executePrismaTestMigrate(validUrl, spawnMock)).toBe(1);
  });

  it('does not leak the password or full URL in validation errors', () => {
    const secret = 'super-secret-password';
    const badUrl = `postgresql://postgres:${secret}@localhost:5434/sanduta`;

    try {
      validatePrismaTestDatabaseMigrationUrl(badUrl);
      throw new Error('Expected validation to fail');
    } catch (error) {
      const message = (error as Error).message;
      expect(message).not.toContain(secret);
      expect(message).not.toContain('postgresql://');
      expect(message).toMatch(/sanduta_test|database/i);
    }
  });
});
