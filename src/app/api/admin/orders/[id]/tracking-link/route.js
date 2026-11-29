import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { orders } from '@/lib/db/schema';
import { requireAdmin } from '@/lib/auth';

export async function POST(request, { params }) {
  try {
    await requireAdmin(request);
    const { id } = await params;
    const token = crypto.randomBytes(24).toString('hex');
    const [order] = await db.update(orders)
      .set({ accessCode: sql`coalesce(${orders.accessCode}, ${token})` })
      .where(and(eq(orders.id, id), isNull(orders.userId)))
      .returning({ id: orders.id, accessCode: orders.accessCode });
    if (!order) return NextResponse.json({ error: 'Guest order not found' }, { status: 404 });
    return NextResponse.json({ accessCode: order.accessCode }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (['Unauthorized', 'Forbidden'].includes(error.message)) return NextResponse.json({ error: error.message }, { status: 403 });
    return NextResponse.json({ error: 'Unable to create tracking link' }, { status: 500 });
  }
}
