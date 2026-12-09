import crypto from 'node:crypto';
import { db } from '@/lib/db';
import { orders, users, orderItems, products, orderStatusHistory } from '@/lib/db/schema';
import { and, desc, eq, gte, ilike, or, sql } from 'drizzle-orm';
import { createTrackingToken } from '@/lib/tracking-access';

export const orderService = {
  /**
   * Admin: List orders with parallelized count query and status/source/search filtering
   */
  async getAdminOrders({ page = 1, limit = 20, status = '', source = '', search = '' } = {}) {
    const offset = (page - 1) * limit;

    const conditions = [];
    if (status === 'payment_pending') {
      conditions.push(eq(orders.paymentStatus, 'pending'));
    } else if (status) {
      conditions.push(eq(orders.status, status));
    }

    if (source === 'manual') {
      conditions.push(sql`coalesce(${orders.shippingAddress}->>'isManual', 'false') = 'true'`);
    } else if (source === 'website') {
      conditions.push(sql`coalesce(${orders.shippingAddress}->>'isManual', 'false') <> 'true'`);
    } else if (source) {
      conditions.push(sql`lower(coalesce(${orders.shippingAddress}->>'source', 'website')) = ${source.toLowerCase()}`);
    }

    if (search && search.trim()) {
      const sanitized = search.trim().replace(/[%_\\]/g, '\\$&');
      const pattern = `%${sanitized}%`;
      conditions.push(
        or(
          sql`cast(${orders.id} as text) ilike ${pattern}`,
          ilike(orders.awbNumber, pattern),
          ilike(orders.guestName, pattern),
          ilike(orders.guestPhone, pattern),
          ilike(orders.guestEmail, pattern),
          ilike(users.name, pattern),
          ilike(users.phone, pattern),
          ilike(users.email, pattern)
        )
      );
    }

    const where =
      conditions.length === 0 ? undefined : conditions.length === 1 ? conditions[0] : and(...conditions);

    // Parallelize list and count queries (leftJoin users included in count when search filters users)
    const countQuery = search && search.trim()
      ? db.select({ count: sql`count(*)::int` }).from(orders).leftJoin(users, eq(orders.userId, users.id)).where(where)
      : db.select({ count: sql`count(*)::int` }).from(orders).where(where);

    const [list, [{ count }]] = await Promise.all([
      db
        .select({
          id: orders.id,
          status: orders.status,
          paymentStatus: orders.paymentStatus,
          paymentMethod: orders.paymentMethod,
          totalAmount: orders.totalAmount,
          createdAt: orders.createdAt,
          couponCode: orders.couponCode,
          guestName: orders.guestName,
          guestEmail: orders.guestEmail,
          guestPhone: orders.guestPhone,
          awbNumber: orders.awbNumber,
          courierProvider: orders.courierProvider,
          courierStatus: orders.courierStatus,
          accessCode: orders.accessCode,
          codAdvanceAmount: orders.codAdvanceAmount,
          codAdvancePaidAt: orders.codAdvancePaidAt,
          isManual: sql`coalesce(${orders.shippingAddress}->>'isManual', 'false') = 'true'`.as('is_manual'),
          orderSource: sql`coalesce(${orders.shippingAddress}->>'source', 'website')`.as('order_source'),
          paymentLabel: sql`${orders.shippingAddress}->>'paymentLabel'`.as('payment_label'),
          userName: users.name,
          userEmail: users.email,
          userPhone: users.phone,
        })
        .from(orders)
        .leftJoin(users, eq(orders.userId, users.id))
        .where(where)
        .orderBy(desc(orders.createdAt))
        .limit(limit)
        .offset(offset),
      countQuery,
    ]);

    return {
      orders: list.map((row) => ({
        ...row,
        trackingCode: row.accessCode ? createTrackingToken(row.accessCode, row.id) : null,
      })),
      pagination: {
        page,
        limit,
        total: count,
        totalPages: Math.ceil(count / limit) || 1,
      },
    };
  },

  /**
   * Admin: Create a Manual / WhatsApp order with optional stock deduction & instant tracking link
   */
  async createManualOrder({ adminId, data }) {
    const cleanPhone = String(data.customerPhone || '').replace(/\D/g, '').slice(-10);
    const shippingFee = Number(data.shippingCharge || 0);
    const discountAmt = Number(data.discountAmount || 0);
    const subtotal = data.items.reduce(
      (sum, item) => sum + Number(item.priceAtPurchase) * Number(item.quantity),
      0
    );
    const totalAmount = Math.max(0, subtotal + shippingFee - discountAmt);

    const paymentMethod = data.paymentType === 'cod' ? 'cod' : 'razorpay';
    const paymentStatus = data.paymentType === 'prepaid_paid' ? 'paid' : 'pending';
    const advanceAmt = data.paymentType === 'cod' ? Math.min(totalAmount, Number(data.codAdvanceAmount || 0)) : 0;

    const paymentLabel =
      data.paymentType === 'prepaid_paid'
        ? 'Prepaid (UPI / Bank — Paid)'
        : data.paymentType === 'prepaid_pending'
          ? 'Prepaid (Awaiting Payment)'
          : advanceAmt > 0
            ? `COD (₹${advanceAmt} Advance Paid)`
            : 'Cash on Delivery (COD)';

    const awb = data.awbNumber ? data.awbNumber.trim() : null;
    const courierProvider = awb
      ? (data.courierProvider && data.courierProvider.trim()) || 'delhivery'
      : 'delhivery';

    const accessCode = crypto.randomBytes(24).toString('hex');

    const shippingAddressPayload = {
      name: data.customerName.trim(),
      line1: data.shippingAddress.line1.trim(),
      line2: data.shippingAddress.line2?.trim() || '',
      city: data.shippingAddress.city.trim(),
      state: data.shippingAddress.state.trim(),
      pincode: data.shippingAddress.pincode.trim(),
      phone: cleanPhone,
      isManual: true,
      source: data.orderSource || 'whatsapp',
      paymentLabel,
      ...(data.paymentRef ? { paymentRef: data.paymentRef.trim() } : {}),
      ...(data.notes ? { notes: data.notes.trim() } : {}),
    };

    const result = await db.transaction(async (tx) => {
      if (data.deductStock) {
        const productItems = data.items.filter((it) => it.productId);
        // Deduplicate & sort product IDs to prevent deadlocks
        const qtyByProduct = new Map();
        for (const it of productItems) {
          qtyByProduct.set(it.productId, (qtyByProduct.get(it.productId) || 0) + Number(it.quantity));
        }

        for (const [productId, qty] of Array.from(qtyByProduct.entries()).sort(([a], [b]) => a.localeCompare(b))) {
          const [updatedProduct] = await tx
            .update(products)
            .set({
              stock: sql`${products.stock} - ${qty}`,
              unitsSold: sql`${products.unitsSold} + ${qty}`,
              isOutOfStock: sql`CASE WHEN ${products.stock} - ${qty} <= 0 THEN true ELSE ${products.isOutOfStock} END`,
            })
            .where(and(eq(products.id, productId), gte(products.stock, qty)))
            .returning({ id: products.id, name: products.name });

          if (!updatedProduct) {
            const matchedItem = productItems.find((it) => it.productId === productId);
            const error = new Error(`Insufficient stock for "${matchedItem?.productName || productId}". Turn off stock deduction or restock first.`);
            error.status = 409;
            throw error;
          }
        }
      }

      const [created] = await tx
        .insert(orders)
        .values({
          userId: null,
          guestName: data.customerName.trim(),
          guestEmail: data.customerEmail?.trim() || null,
          guestPhone: cleanPhone,
          shippingAddress: shippingAddressPayload,
          status: data.initialStatus || 'confirmed',
          paymentStatus,
          paymentMethod,
          shippingCharge: shippingFee.toFixed(2),
          discountAmount: discountAmt.toFixed(2),
          totalAmount: totalAmount.toFixed(2),
          codAdvanceAmount: advanceAmt.toFixed(2),
          codAdvancePaidAt: advanceAmt > 0 ? new Date() : null,
          codAdvancePaymentId: advanceAmt > 0 && data.paymentRef ? data.paymentRef.trim() : null,
          razorpayPaymentId: paymentStatus === 'paid' ? (data.paymentRef?.trim() || `MANUAL-${Date.now()}`) : null,
          courierProvider,
          awbNumber: awb,
          courierStatus: awb ? 'Manifested' : null,
          courierStatusUpdatedAt: awb ? new Date() : null,
          accessCode,
        })
        .returning();

      for (const item of data.items) {
        await tx.insert(orderItems).values({
          orderId: created.id,
          productId: item.productId || null,
          productName: item.productName.trim(),
          productImage: item.productImage?.trim() || null,
          quantity: Number(item.quantity),
          priceAtPurchase: Number(item.priceAtPurchase).toFixed(2),
        });
      }

      const sourceName = (data.orderSource || 'whatsapp').toUpperCase();
      await tx.insert(orderStatusHistory).values({
        orderId: created.id,
        status: created.status,
        note: `Manual ${sourceName} order created by admin ${adminId}.${awb ? ` AWB: ${awb} (${courierProvider}).` : ''}${data.notes ? ` Note: ${data.notes.trim()}` : ''}`,
      });

      return created;
    });

    return {
      order: result,
      trackingCode: createTrackingToken(result.accessCode, result.id),
    };
  },

  /**
   * Admin: Quick update payment status (e.g. mark paid)
   */
  async updatePaymentStatus(orderId, paymentStatus) {
    const [updated] = await db
      .update(orders)
      .set({ paymentStatus })
      .where(eq(orders.id, orderId))
      .returning();

    if (!updated) {
      const error = new Error('Order not found');
      error.status = 404;
      throw error;
    }

    await db.insert(orderStatusHistory).values({
      orderId,
      status: updated.status,
      note: `Payment status updated to ${paymentStatus} by admin.`,
    });

    return updated;
  },
};
