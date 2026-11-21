import { NextRequest, NextResponse } from 'next/server';
import { CustomerSource } from '@prisma/client';
import { requireRole } from '@/lib/auth-helpers';
import { prisma } from '@/lib/prisma';

export async function GET(request: NextRequest) {
  const { user, error } = await requireRole(['OPERATOR', 'ADMIN', 'MANAGER']);
  if (error) {
    return error;
  }

  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get('q') || '').trim();
    const take = Math.min(parseInt(searchParams.get('limit') || '15', 10), 50);

    const customers = await prisma.customer.findMany({
      where: q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
            ],
          }
        : undefined,
      orderBy: { updatedAt: 'desc' },
      take,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        company: true,
        source: true,
      },
    });

    return NextResponse.json({ customers, requestedBy: user.id });
  } catch (err) {
    console.error('Operator customer search failed', err);
    return NextResponse.json({ error: 'Failed to search customers' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const { user, error } = await requireRole(['OPERATOR', 'ADMIN', 'MANAGER']);
  if (error) {
    return error;
  }

  try {
    const body = await request.json();
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const phone = typeof body?.phone === 'string' ? body.phone.trim() : '';
    const company = typeof body?.company === 'string' ? body.company.trim() : undefined;

    if (!name) {
      return NextResponse.json({ error: 'Client name is required.' }, { status: 400 });
    }

    if (!email) {
      return NextResponse.json({ error: 'Client email is required for quick create.' }, { status: 400 });
    }

    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return NextResponse.json({ error: 'Invalid client email.' }, { status: 400 });
    }

    const existing = await prisma.customer.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json({ error: 'A customer with this email already exists.' }, { status: 409 });
    }

    const created = await prisma.customer.create({
      data: {
        name,
        email,
        phone: phone || undefined,
        company,
        source: CustomerSource.OFFLINE,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        company: true,
        source: true,
      },
    });

    return NextResponse.json({ customer: created, createdBy: user.id }, { status: 201 });
  } catch (err) {
    console.error('Operator customer quick create failed', err);
    return NextResponse.json({ error: 'Failed to create customer' }, { status: 500 });
  }
}
