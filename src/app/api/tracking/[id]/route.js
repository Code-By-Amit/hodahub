import { NextResponse } from 'next/server';
import { eq, asc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { orders, shipmentTrackingEvents } from '@/lib/db/schema';
import { canAccessTrackingLink } from '@/lib/tracking-access';
import { trackDelhiveryShipment } from '@/lib/delhivery';
import { checkRateLimit, getClientIP } from '@/lib/rateLimit';
import { syncCourierOrder } from '@/lib/sync-courier-order';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

export async function GET(request, { params }) {
  try {
    const limit = await checkRateLimit(`public-tracking:${getClientIP(request)}`, 60, 60);
    if (!limit.success) return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429, headers });
    const { id } = await params;
    const code = new URL(request.url).searchParams.get('accessCode');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return NextResponse.json({ error: 'Tracking link not found' }, { status: 404, headers });
    const [order] = await db.select({ id: orders.id, accessCode: orders.accessCode, status: orders.status, awbNumber: orders.awbNumber, courierStatus: orders.courierStatus, courierProvider: orders.courierProvider, paymentMethod: orders.paymentMethod, paymentStatus: orders.paymentStatus, totalAmount: orders.totalAmount, codAdvanceAmount: orders.codAdvanceAmount, codAdvancePaidAt: orders.codAdvancePaidAt, deliveredAt: orders.deliveredAt }).from(orders).where(eq(orders.id, id)).limit(1);
    if (!order || !canAccessTrackingLink(order.accessCode, order.id, code)) return NextResponse.json({ error: 'Tracking link not found' }, { status: 404, headers });
    const codDue = order.paymentMethod === 'cod' && !['paid', 'refunded'].includes(order.paymentStatus) ? Math.max(0, Number(order.totalAmount || 0) - (order.codAdvancePaidAt ? Number(order.codAdvanceAmount || 0) : 0)) : null;
    if (!order.awbNumber) return NextResponse.json({ orderStatus: order.status, awbNumber: null, codDue, events: [] }, { headers });
    if (order.courierProvider && order.courierProvider.toLowerCase() !== 'delhivery') {
      const events = await db.select({ status: shipmentTrackingEvents.status, eventTimestamp: shipmentTrackingEvents.eventTimestamp }).from(shipmentTrackingEvents).where(eq(shipmentTrackingEvents.orderId, id)).orderBy(asc(shipmentTrackingEvents.eventTimestamp));
      return NextResponse.json({ orderStatus: order.status, awbNumber: order.awbNumber, courierProvider: order.courierProvider, courierStatus: order.courierStatus, codDue, manual: true, events }, { headers });
    }
    const tracking = await trackDelhiveryShipment(order.awbNumber);
    const orderStatus = await syncCourierOrder(order, tracking);
    return NextResponse.json({
      orderStatus,
      awbNumber: order.awbNumber,
      courierProvider: 'Delhivery',
      codDue,
      courierStatus: tracking.status || (tracking.unavailable ? null : order.courierStatus) || null,
      statusType: tracking.statusType || null,
      statusInstructions: tracking.statusInstructions || null,
      expectedDeliveryDate: tracking.expectedDeliveryDate || null,
      unavailable: Boolean(tracking.unavailable),
      events: (tracking.events || []).map(({ status, location, eventTimestamp }) => ({ status, location, eventTimestamp })),
    }, { headers });
  } catch {
    return NextResponse.json({ error: 'Tracking is temporarily unavailable.' }, { status: 503, headers });
  }
}
