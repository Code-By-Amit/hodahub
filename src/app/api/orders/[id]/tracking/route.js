import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { orders, shipmentTrackingEvents } from '@/lib/db/schema';
import { eq, asc } from 'drizzle-orm';
import { getAuthUser } from '@/lib/auth';
import { canAccessOrder } from '@/lib/order-access';
import { trackDelhiveryShipment } from '@/lib/delhivery';
import { syncCourierOrder } from '@/lib/sync-courier-order';

export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  try {
    const user = await getAuthUser(request);
    const { id } = await params;

    const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // This endpoint persists courier status, so it uses the same authorization contract as
    // GET /api/orders/[id] and must not be reachable anonymously.
    const { searchParams } = new URL(request.url);
    const accessCode = searchParams.get('accessCode');

    if (!canAccessOrder(user, order, accessCode)) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const codDue = order.paymentMethod === 'cod' && !['paid', 'refunded'].includes(order.paymentStatus) ? Math.max(0, Number(order.totalAmount || 0) - (order.codAdvancePaidAt ? Number(order.codAdvanceAmount || 0) : 0)) : null;
    if (!order.awbNumber) {
      return NextResponse.json({
        status: order.status || 'Pending',
        courierProvider: order.courierProvider || 'delhivery',
        awbNumber: null,
        codDue,
        events: [],
      });
    }

    if (order.courierProvider && order.courierProvider.toLowerCase() !== 'delhivery') {
      const events = await db.select().from(shipmentTrackingEvents).where(eq(shipmentTrackingEvents.orderId, id)).orderBy(asc(shipmentTrackingEvents.eventTimestamp));
      return NextResponse.json({ courierProvider: order.courierProvider, awbNumber: order.awbNumber, orderStatus: order.status, courierStatus: order.courierStatus, codDue, manual: true, events });
    }
    // Live track fetch
    const trackingInfo = await trackDelhiveryShipment(order.awbNumber);
    const orderStatus = await syncCourierOrder(order, trackingInfo);

    // Update courier status on order
    if (trackingInfo.status && trackingInfo.status !== order.courierStatus) {
      await db
        .update(orders)
        .set({
          courierStatus: trackingInfo.status,
          courierStatusUpdatedAt: new Date(),
        })
        .where(eq(orders.id, id));
    }

    // Cache new tracking events
    if (Array.isArray(trackingInfo.events) && trackingInfo.events.length > 0) {
      const existingEvents = await db
        .select()
        .from(shipmentTrackingEvents)
        .where(eq(shipmentTrackingEvents.orderId, id));

      for (const evt of trackingInfo.events) {
        const isDuplicate = existingEvents.some(
          (e) =>
            e.status === evt.status &&
            e.location === evt.location &&
            new Date(e.eventTimestamp).getTime() === new Date(evt.eventTimestamp).getTime()
        );

        if (!isDuplicate) {
          await db.insert(shipmentTrackingEvents).values({
            orderId: id,
            status: evt.status,
            location: evt.location || null,
            remark: evt.remark || null,
            eventTimestamp: evt.eventTimestamp ? new Date(evt.eventTimestamp) : new Date(),
          });
        }
      }
    }

    // Retrieve cached timeline
    const cachedEvents = await db
      .select()
      .from(shipmentTrackingEvents)
      .where(eq(shipmentTrackingEvents.orderId, id))
      .orderBy(asc(shipmentTrackingEvents.eventTimestamp));

    return NextResponse.json({
      courierProvider: order.courierProvider || 'delhivery',
      codDue,
      orderStatus,
      awbNumber: order.awbNumber,
      courierStatus: trackingInfo.status || (trackingInfo.unavailable ? null : order.courierStatus) || 'Tracking unavailable',
      statusType: trackingInfo.statusType || null,
      statusInstructions: trackingInfo.statusInstructions || null,
      expectedDeliveryDate: trackingInfo.expectedDeliveryDate || null,
      unavailable: Boolean(trackingInfo.unavailable),
      events: cachedEvents.length > 0 ? cachedEvents : trackingInfo.events || [],
    });
  } catch (error) {
    console.error('Tracking API error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch shipment tracking details' },
      { status: 500 }
    );
  }
}
