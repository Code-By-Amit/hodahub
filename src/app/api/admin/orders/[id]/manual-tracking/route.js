import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { orders, orderStatusHistory, shipmentTrackingEvents } from '@/lib/db/schema';
import { requireAdmin } from '@/lib/auth';

const stages = ['Manifested', 'Picked up', 'In transit', 'Out for delivery', 'Delivered'];
export async function POST(request, { params }) {
  try {
    await requireAdmin(request);
    const { id } = await params;
    const { status } = await request.json();
    if (!stages.includes(status)) return NextResponse.json({ error: 'Choose a valid tracking status.' }, { status: 400 });
    return await db.transaction(async (tx) => {
      const [order] = await tx.select().from(orders).where(eq(orders.id, id)).for('update');
      if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      if (!order.awbNumber || !order.courierProvider || order.courierProvider.toLowerCase() === 'delhivery' || !['confirmed', 'packed', 'shipped'].includes(order.status)) return NextResponse.json({ error: 'Manual updates are only available for active non-Delhivery shipments.' }, { status: 409 });
      if (order.paymentMethod === 'razorpay' && order.paymentStatus !== 'paid') return NextResponse.json({ error: 'Online payment must be completed first.' }, { status: 409 });
      const oldIndex = stages.findIndex((item) => item.toLowerCase() === String(order.courierStatus || '').toLowerCase());
      const newIndex = stages.indexOf(status);
      if (newIndex < oldIndex) return NextResponse.json({ error: 'Tracking status cannot move backwards.' }, { status: 409 });
      if (newIndex === oldIndex) return NextResponse.json({ order });
      if (status === 'Delivered' && order.status !== 'shipped') return NextResponse.json({ error: 'Mark the shipment picked up or in transit before delivery.' }, { status: 409 });
      const nextStatus = status === 'Delivered' ? 'delivered' : newIndex >= 1 ? 'shipped' : order.status;
      const [updated] = await tx.update(orders).set({ courierStatus: status, courierStatusUpdatedAt: new Date(), status: nextStatus, ...(nextStatus === 'delivered' ? { deliveredAt: order.deliveredAt || new Date() } : {}) }).where(eq(orders.id, id)).returning();
      await tx.insert(shipmentTrackingEvents).values({ orderId: id, status, eventTimestamp: new Date() });
      await tx.insert(orderStatusHistory).values({ orderId: id, status: nextStatus, note: `Manual ${order.courierProvider} tracking update: ${status}.` });
      return NextResponse.json({ order: updated });
    });
  } catch (error) {
    if (['Unauthorized', 'Forbidden'].includes(error.message)) return NextResponse.json({ error: error.message }, { status: 403 });
    return NextResponse.json({ error: 'Unable to update tracking status.' }, { status: 500 });
  }
}
