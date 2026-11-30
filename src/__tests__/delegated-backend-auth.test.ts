import { describe, expect, it } from 'vitest';
import { buildDelegatedIdentityHeaders } from '@/lib/backend-delegated-auth';
import { verifyDelegatedIdentity } from '../../backend/src/shared/delegated-auth';

describe('delegated backend auth boundary', () => {
  it('accepts a valid signed delegated identity for an allowed role', () => {
    process.env.NESTJS_BACKEND_SHARED_SECRET = 'shared-secret-test';

    const headers = buildDelegatedIdentityHeaders({
      userId: 'user-123',
      email: 'admin@sanduta.art',
      role: 'ADMIN',
      scope: 'purchase-receiving',
    });

    const result = verifyDelegatedIdentity(headers, {
      allowedRoles: ['ADMIN', 'MANAGER', 'OPERATOR'],
      scope: 'purchase-receiving',
    });

    expect(result).toMatchObject({
      userId: 'user-123',
      email: 'admin@sanduta.art',
      role: 'ADMIN',
    });
  });

  it('rejects a forged delegated identity payload or role', () => {
    process.env.NESTJS_BACKEND_SHARED_SECRET = 'shared-secret-test';

    const headers = buildDelegatedIdentityHeaders({
      userId: 'user-123',
      email: 'admin@sanduta.art',
      role: 'ADMIN',
      scope: 'purchase-receiving',
    });

    const tampered = {
      ...headers,
      'x-sanduta-delegated-user-role': 'VIEWER',
    };

    expect(() =>
      verifyDelegatedIdentity(tampered, {
        allowedRoles: ['ADMIN', 'MANAGER', 'OPERATOR'],
        scope: 'purchase-receiving',
      }),
    ).toThrow(/forged|invalid|forbidden/i);
  });

  it('rejects an expired delegated identity payload', () => {
    process.env.NESTJS_BACKEND_SHARED_SECRET = 'shared-secret-test';

    const headers = buildDelegatedIdentityHeaders({
      userId: 'user-123',
      email: 'admin@sanduta.art',
      role: 'ADMIN',
      scope: 'purchase-receiving',
      issuedAt: Date.now() - 1000 * 60 * 10,
    });

    expect(() =>
      verifyDelegatedIdentity(headers, {
        allowedRoles: ['ADMIN'],
        scope: 'purchase-receiving',
        maxAgeMs: 5000,
      }),
    ).toThrow(/expired|stale|too old/i);
  });
});
