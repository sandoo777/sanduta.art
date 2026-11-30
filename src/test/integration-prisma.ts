import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { getTestDatabaseUrl, sanitizeDatabaseUrlForLogging } from '@/test/test-db';

const integrationClients = new Map<string, { prisma: PrismaClient; pool: Pool }>();

async function closeClientResources(prisma: PrismaClient, pool: Pool): Promise<void> {
  let primaryError: unknown;

  try {
    await prisma.$disconnect();
  } catch (error) {
    primaryError = error;
  } finally {
    try {
      await pool.end();
    } catch (poolError) {
      if (primaryError) {
        throw primaryError;
      }
      throw poolError;
    }
  }
}

export function createIntegrationPrismaClient(rawUrl?: string): {
  prisma: PrismaClient;
  pool: Pool;
  close: () => Promise<void>;
} {
  const url = getTestDatabaseUrl(rawUrl || process.env.TEST_DATABASE_URL);

  const existing = integrationClients.get(url);
  if (existing) {
    return {
      prisma: existing.prisma,
      pool: existing.pool,
      close: async () => {
        try {
          await closeClientResources(existing.prisma, existing.pool);
        } finally {
          integrationClients.delete(url);
        }
      },
    };
  }

  const pool = new Pool({
    connectionString: url,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });

  const prisma = new PrismaClient({
    adapter: new PrismaPg(pool),
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

  const client = { prisma, pool };
  integrationClients.set(url, client);

  return {
    prisma,
    pool,
    close: async () => {
      try {
        await closeClientResources(prisma, pool);
      } finally {
        integrationClients.delete(url);
      }
    },
  };
}

export async function closeIntegrationPrismaClient(rawUrl?: string): Promise<void> {
  const url = getTestDatabaseUrl(rawUrl || process.env.TEST_DATABASE_URL);
  const existing = integrationClients.get(url);
  if (!existing) return;

  try {
    await closeClientResources(existing.prisma, existing.pool);
  } finally {
    integrationClients.delete(url);
  }
}

export function describeTestDatabaseUrl(rawUrl?: string): string {
  const value = rawUrl || process.env.TEST_DATABASE_URL;
  return value ? sanitizeDatabaseUrlForLogging(value) : '[missing TEST_DATABASE_URL]';
}
