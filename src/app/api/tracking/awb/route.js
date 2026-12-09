import { NextResponse } from 'next/server';
import { eq, asc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { orders, shipmentTrackingEvents } from '@/lib/db/schema';
import { trackDelhiveryShipment } from '@/lib/delhivery';
import { checkRateLimit, getClientIP } from '@/lib/rateLimit';
import { syncCourierOrder } from '@/lib/sync-courier-order';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

export async function GET(request) {
  try {
    const limit = await checkRateLimit(`public-awb-tracking:${getClientIP(request)}`, 30, 60);
    if (!limit.success) {
      return NextResponse.json(
        { error: 'Too many tracking requests. Please wait a minute and try again.' },
        { status: 429, headers }
      );
    }

    const awb = (new URL(request.url).searchParams.get('awb') || '').trim();
    if (!awb || awb.length < 5 || awb.length > 100 || !/^[a-zA-Z0-9-]+$/.test(awb)) {
      return NextResponse.json(
        { error: 'Please enter a valid AWB tracking number.' },
        { status: 400, headers }
      );
    }

    // Check if an order in our DB carries this AWB (without selecting or returning any customer PII)
    const [order] = await db
      .select({
        id: orders.id,
        status: orders.status,
        awbNumber: orders.awbNumber,
        courierStatus: orders.courierStatus,
        courierProvider: orders.courierProvider,
        paymentMethod: orders.paymentMethod,
        paymentStatus: orders.paymentStatus,
        deliveredAt: orders.deliveredAt,
      })
      .from(orders)
      .where(eq(orders.awbNumber, awb))
      .limit(1);

    // If matched to a manual / non-Delhivery courier in our database, use recorded scan timeline
    if (order && order.courierProvider && order.courierProvider.toLowerCase() !== 'delhivery') {
      const events = await db
        .select({
          status: shipmentTrackingEvents.status,
          location: shipmentTrackingEvents.location,
          eventTimestamp: shipmentTrackingEvents.eventTimestamp,
        })
        .from(shipmentTrackingEvents)
        .where(eq(shipmentTrackingEvents.orderId, order.id))
        .orderBy(asc(shipmentTrackingEvents.eventTimestamp));

      return NextResponse.json(
        {
          found: true,
          awbNumber: order.awbNumber,
          orderStatus: order.status,
          courierProvider: order.courierProvider,
          courierStatus: order.courierStatus || null,
          manual: true,
          events: events.map(({ status, location, eventTimestamp }) => ({
            status,
            location,
            eventTimestamp,
          })),
        },
        { headers }
      );
    }

    // Track live via Delhivery account API (works both for website/manual orders & direct Delhivery panel shipments)
    const tracking = await trackDelhiveryShipment(awb);

    if (order) {
      const orderStatus = await syncCourierOrder(order, tracking);
      return NextResponse.json(
        {
          found: true,
          awbNumber: order.awbNumber,
          orderStatus,
          courierProvider: 'Delhivery',
          courierStatus: tracking.status || (tracking.unavailable ? null : order.courierStatus) || null,
          statusType: tracking.statusType || null,
          statusInstructions: tracking.statusInstructions || null,
          expectedDeliveryDate: tracking.expectedDeliveryDate || null,
          unavailable: Boolean(tracking.unavailable),
          events: (tracking.events || []).map(({ status, location, eventTimestamp }) => ({
            status,
            location,
            eventTimestamp,
          })),
        },
        { headers }
      );
    }

    if (tracking.unavailable && tracking.notFound) {
      return NextResponse.json(
        { error: 'No shipment found for this AWB number. Please verify the number or paste your HodaHub tracking link.' },
        { status: 404, headers }
      );
    }

    if (tracking.unavailable) {
      return NextResponse.json(
        { error: 'Live Delhivery tracking is currently unavailable. Please try again in a moment.' },
        { status: 503, headers }
      );
    }

    const derivedOrderStatus =
      /delivered/i.test(tracking.status || '') && String(tracking.statusType || '').toUpperCase() !== 'RT'
        ? 'delivered'
        : 'shipped';

    return NextResponse.json(
      {
        found: true,
        awbNumber: awb,
        orderStatus: derivedOrderStatus,
        courierProvider: 'Delhivery',
        courierStatus: tracking.status || null,
        statusType: tracking.statusType || null,
        statusInstructions: tracking.statusInstructions || null,
        expectedDeliveryDate: tracking.expectedDeliveryDate || null,
        unavailable: false,
        events: (tracking.events || []).map(({ status, location, eventTimestamp }) => ({
          status,
          location,
          eventTimestamp,
        })),
      },
      { headers }
    );
  } catch {
    return NextResponse.json(
      { error: 'Tracking is temporarily unavailable.' },
      { status: 503, headers }
    );
  }
}
