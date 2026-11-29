import { db } from '@/lib/db';
import { coupons, orders } from '@/lib/db/schema';
import { desc, sql, eq } from 'drizzle-orm';

export const couponService = {
  /**
   * Admin: List coupons with parallel list and count queries
   */
  async getAdminCoupons({ page = 1, limit = 20 } = {}) {
    const offset = (page - 1) * limit;

    const [list, [{ count }]] = await Promise.all([
      db.select().from(coupons).orderBy(desc(coupons.createdAt)).limit(limit).offset(offset),
      db.select({ count: sql`count(*)::int` }).from(coupons),
    ]);

    return {
      coupons: list,
      pagination: {
        page,
        limit,
        total: count,
        totalPages: Math.ceil(count / limit) || 1,
      },
    };
  },

  /**
   * Admin: Create coupon
   */
  async createCoupon({ code, type, value, minOrderAmount, expiresAt, isActive, usageLimit, perCustomerLimit }) {
    const [coupon] = await db
      .insert(coupons)
      .values({
        code: code.toUpperCase(),
        type,
        value: value.toString(),
        usageLimit: usageLimit ?? null,
        perCustomerLimit: perCustomerLimit ?? null,
        minOrderAmount: minOrderAmount ? minOrderAmount.toString() : '0',
        expiresAt: expiresAt ? new Date(expiresAt) : null,
        isActive: isActive !== false,
      })
      .returning();

    return coupon;
  },

  /**
   * Admin: Update or toggle coupon
   */
  async updateCoupon(id, patch) {
    const updateData = {};
    for (const key of ['usageLimit', 'perCustomerLimit']) {
      if (patch[key] != null && (!Number.isInteger(patch[key]) || patch[key] < 1)) {
        const error = new Error('Usage limits must be positive whole numbers');
        error.status = 400;
        throw error;
      }
    }
    if (patch.code) updateData.code = patch.code.toUpperCase();
    if (patch.type) updateData.type = patch.type;
    if (patch.usageLimit !== undefined) updateData.usageLimit = patch.usageLimit;
    if (patch.perCustomerLimit !== undefined) updateData.perCustomerLimit = patch.perCustomerLimit;
    if (patch.value !== undefined) updateData.value = patch.value.toString();
    if (patch.minOrderAmount !== undefined) {
      updateData.minOrderAmount = patch.minOrderAmount ? patch.minOrderAmount.toString() : '0';
    }
    if (patch.expiresAt !== undefined) {
      updateData.expiresAt = patch.expiresAt ? new Date(patch.expiresAt) : null;
    }
    if (patch.isActive !== undefined) {
      updateData.isActive = Boolean(patch.isActive);
    }

    return db.transaction(async (tx) => {
      const [existing] = await tx.select().from(coupons).where(eq(coupons.id, id)).for('update');
      if (!existing) {
        const error = new Error('Coupon not found');
        error.status = 404;
        throw error;
      }
      if (updateData.code && updateData.code !== existing.code) {
        const [used] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.couponCode, existing.code)).limit(1);
        if (used) {
          const error = new Error('A coupon code cannot be changed after it has been used. Create a new coupon instead.');
          error.status = 409;
          throw error;
        }
      }
      const [coupon] = await tx.update(coupons).set(updateData).where(eq(coupons.id, id)).returning();
      return coupon;
    });
  },

  /**
   * Admin: Delete coupon
   */
  async deleteCoupon(id) {
    const [deleted] = await db.delete(coupons).where(eq(coupons.id, id)).returning();
    if (!deleted) {
      const error = new Error('Coupon not found');
      error.status = 404;
      throw error;
    }
    return { success: true };
  },
};
