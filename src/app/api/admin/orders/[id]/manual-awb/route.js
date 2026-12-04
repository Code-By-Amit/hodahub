import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { orders, orderStatusHistory } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { requireAdmin } from '@/lib/auth';

export async function POST(request, { params }) {
  try {
    await requireAdmin(request);
    const { id } = await params;
    const body = await request.json();

    const awbNumber = (body.awbNumber || '').toString().trim();
    const courierProvider = String(body.courierProvider === undefined ? 'delhivery' : body.courierProvider).trim();
    if (!/^[a-zA-Z0-9 .&-]{2,50}$/.test(courierProvider)) return NextResponse.json({ error: 'Enter a valid courier name' }, { status: 400 });

    if (!awbNumber || awbNumber.length > 100 || !/^[a-zA-Z0-9-]+$/.test(awbNumber)) {
      return NextResponse.json({ error: 'Tracking / AWB Number is required' }, { status: 400 });
    }

    return await db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, id)).for('update');

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (!['confirmed', 'packed', 'shipped'].includes(order.status) || (order.paymentMethod === 'razorpay' && order.paymentStatus !== 'paid')) return NextResponse.json({ error: 'Confirm the order and collect online payment before adding a shipment.' }, { status: 409 });
    if (order.awbNumber && order.awbNumber !== awbNumber) return NextResponse.json({ error: 'A shipment already exists. Contact support before replacing it.' }, { status: 409 });
    if (order.awbNumber && order.courierProvider && order.courierProvider.toLowerCase() !== courierProvider.toLowerCase()) return NextResponse.json({ error: 'The courier cannot be changed for an existing shipment.' }, { status: 409 });
    if (order.status === 'cancelled') {
      return NextResponse.json({ error: 'Cannot add tracking number to a cancelled order' }, { status: 400 });
    }

    const [updatedOrder] = await tx
      .update(orders)
      .set({
        awbNumber,
        courierProvider,
        courierStatus: order.courierStatus || null,
        courierStatusUpdatedAt: new Date(),
      })
      .where(eq(orders.id, id))
      .returning();

    await tx.insert(orderStatusHistory).values({
      orderId: id,
      status: order.status,
      note: `Tracking number manually entered (AWB: ${awbNumber})`,
    });

    return NextResponse.json({
      message: 'Tracking number saved successfully!',
      order: updatedOrder,
    });
    });
  } catch (error) {
    if (error.message === 'Unauthorized' || error.message === 'Forbidden') {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    console.error('Manual AWB entry error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to save tracking number' },
      { status: 500 }
    );
  }
}
