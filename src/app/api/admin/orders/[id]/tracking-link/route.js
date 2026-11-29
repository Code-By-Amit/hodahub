import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { orders } from '@/lib/db/schema';
import { requireAdmin } from '@/lib/auth';
import { createTrackingToken } from '@/lib/tracking-access';

export async function POST(request, { params }) {
  try {
    await requireAdmin(request);
    const { id } = await params;
    const token = crypto.randomBytes(24).toString('hex');
    const [order] = await db.update(orders)
      .set({ accessCode: sql`coalesce(${orders.accessCode}, ${token})` })
      .where(eq(orders.id, id))
      .returning({ id: orders.id, accessCode: orders.accessCode });
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    return NextResponse.json({ accessCode: order.accessCode, trackingCode: createTrackingToken(order.accessCode, order.id) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (['Unauthorized', 'Forbidden'].includes(error.message)) return NextResponse.json({ error: error.message }, { status: 403 });
    return NextResponse.json({ error: 'Unable to create tracking link' }, { status: 500 });
  }
}
