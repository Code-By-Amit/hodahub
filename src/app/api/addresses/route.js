import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { addresses } from '@/lib/db/schema';
import { eq, desc } from 'drizzle-orm';
import { requireAuth } from '@/lib/auth';

export async function GET(request) {
  try {
    const user = await requireAuth(request);
    const list = await db.select().from(addresses).where(eq(addresses.userId, user.id)).orderBy(desc(addresses.createdAt));
    return NextResponse.json({ addresses: list });
  } catch (error) {
    if (error.message === 'Unauthorized') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: 'Failed to fetch addresses' }, { status: 500 });
  }
}

import { addressSchema } from '@/lib/validations';
import { formatZodErrorResponse } from '@/lib/zod-utils';

export async function POST(request) {
  try {
    const user = await requireAuth(request);
    const body = await request.json();

    const parseResult = addressSchema.safeParse(body);
    if (!parseResult.success) {
      return NextResponse.json(
        formatZodErrorResponse(parseResult, 'Invalid address details'),
        { status: 400 }
      );
    }

    const { fullName, label, line1, line2, city, state, pincode, phone } = parseResult.data;

    const [address] = await db.insert(addresses).values({
      userId: user.id,
      fullName,
      label: label || null,
      line1,
      line2: line2 || null,
      city,
      state,
      pincode,
      phone: phone || null,
    }).returning();

    return NextResponse.json({ address }, { status: 201 });
  } catch (error) {
    if (error.message === 'Unauthorized') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: 'Failed to create address' }, { status: 500 });
  }
}
