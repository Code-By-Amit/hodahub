import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { orders } from '@/lib/db/schema';
import { canAccessTrackingLink } from '@/lib/tracking-access';
import { trackDelhiveryShipment } from '@/lib/delhivery';
import { checkRateLimit, getClientIP } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

export async function GET(request, { params }) {
  try {
    const limit = await checkRateLimit(`public-tracking:${getClientIP(request)}`, 60, 60);
    if (!limit.success) return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429, headers });
    const { id } = await params;
    const code = new URL(request.url).searchParams.get('accessCode');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return NextResponse.json({ error: 'Tracking link not found' }, { status: 404, headers });
    const [order] = await db.select({ id: orders.id, accessCode: orders.accessCode, status: orders.status, awbNumber: orders.awbNumber, courierStatus: orders.courierStatus }).from(orders).where(eq(orders.id, id)).limit(1);
    if (!order || !canAccessTrackingLink(order.accessCode, order.id, code)) return NextResponse.json({ error: 'Tracking link not found' }, { status: 404, headers });
    if (!order.awbNumber) return NextResponse.json({ orderStatus: order.status, awbNumber: null, events: [] }, { headers });
    const tracking = await trackDelhiveryShipment(order.awbNumber);
    return NextResponse.json({
      orderStatus: order.status,
      awbNumber: order.awbNumber,
      courierStatus: tracking.status || order.courierStatus || null,
      unavailable: Boolean(tracking.unavailable),
      events: (tracking.events || []).map(({ status, location, eventTimestamp }) => ({ status, location, eventTimestamp })),
    }, { headers });
  } catch {
    return NextResponse.json({ error: 'Tracking is temporarily unavailable.' }, { status: 503, headers });
  }
}
