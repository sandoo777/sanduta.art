import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next-auth', () => ({
  getServerSession: vi.fn(async () => ({
    user: {
      id: 'user-1',
      email: 'user-1@test.local',
      role: 'VIEWER',
    },
  })),
}));

vi.mock('bcryptjs', () => ({
  default: {
    compare: vi.fn(async () => true),
    hash: vi.fn(async () => 'hashed-password'),
  },
}));

vi.mock('otplib', () => ({
  authenticator: {
    verify: vi.fn(() => true),
  },
}));

vi.mock('@/lib/auth', () => ({
  authOptions: {},
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    securityActivity: {
      create: vi.fn(),
    },
  },
}));

import { getServerSession } from 'next-auth';
import { prisma } from '@/lib/prisma';
import { POST as changePassword } from '@/app/api/account/password/route';
import { POST as disable2fa } from '@/app/api/account/security/2fa/disable/route';
import { POST as enable2fa } from '@/app/api/account/security/2fa/enable/route';

describe('Account auth operations regressions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({
      user: {
        id: 'user-1',
        email: 'user-1@test.local',
        role: 'VIEWER',
      },
    } as never);
  });

  it('rejects password change with missing required fields', async () => {
    const response = await changePassword(
      new NextRequest('http://localhost/api/account/password', {
        method: 'POST',
        body: JSON.stringify({ oldPassword: '' }),
        headers: { 'content-type': 'application/json' },
      }),
    );

    expect(response.status).toBe(400);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('returns 401 for password route when session is missing', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce(null as never);

    const response = await changePassword(
      new NextRequest('http://localhost/api/account/password', {
        method: 'POST',
        body: JSON.stringify({ oldPassword: 'old', newPassword: 'newpassword123' }),
        headers: { 'content-type': 'application/json' },
      }),
    );

    expect(response.status).toBe(401);
  });

  it('rejects 2FA enable when payload is incomplete', async () => {
    const response = await enable2fa(
      new NextRequest('http://localhost/api/account/security/2fa/enable', {
        method: 'POST',
        body: JSON.stringify({ secret: 'abc', code: '' }),
        headers: { 'content-type': 'application/json' },
      }),
    );

    expect(response.status).toBe(400);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('rejects 2FA disable when code is missing', async () => {
    const response = await disable2fa(
      new NextRequest('http://localhost/api/account/security/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({}),
        headers: { 'content-type': 'application/json' },
      }),
    );

    expect(response.status).toBe(400);
  });
});
