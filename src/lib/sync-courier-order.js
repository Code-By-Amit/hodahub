import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { orders, orderStatusHistory } from '@/lib/db/schema';
import { courierOrderStatus } from '@/lib/order-rules';

// Apply only actual forward-moving Delhivery scans, with a compare-and-set guard.
export async function syncCourierOrder(order, tracking) {
  if (tracking?.unavailable || !tracking?.status || (order.courierProvider && order.courierProvider.toLowerCase() !== 'delhivery')) return order.status;
  const status = courierOrderStatus(tracking.status, order.status, tracking.statusType);
  if (!status || status === order.status || (order.paymentMethod === 'razorpay' && order.paymentStatus !== 'paid')) return order.status;
  return db.transaction(async (tx) => {
    const [updated] = await tx.update(orders).set({ status, ...(status === 'delivered' ? { deliveredAt: order.deliveredAt || new Date() } : {}) }).where(and(eq(orders.id, order.id), eq(orders.status, order.status), eq(orders.awbNumber, order.awbNumber))).returning({ status: orders.status });
    if (!updated) return order.status;
    await tx.insert(orderStatusHistory).values({ orderId: order.id, status, note: `Updated from Delhivery tracking (${tracking.status}).` });
    return status;
  });
}
