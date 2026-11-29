import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { coupons, orders } from '@/lib/db/schema';
import { eq, and, sql } from 'drizzle-orm';
import { checkRateLimit, getClientIP } from '@/lib/rateLimit';

export async function POST(request) {
  try {
    const ip = getClientIP(request);
    const rateLimit = await checkRateLimit(`coupon_validate:${ip}`, 10, 60);
    if (!rateLimit.success) {
      return NextResponse.json(
        { error: 'Too many coupon validation attempts. Please try again later.' },
        { status: 429 }
      );
    }

    const { code, subtotal } = await request.json();
    if (typeof code !== 'string' || code.length > 50 || !Number.isFinite(subtotal) || subtotal < 0) return NextResponse.json({ error: 'Invalid coupon or subtotal' }, { status: 400 });

    if (!code) return NextResponse.json({ error: 'Coupon code is required' }, { status: 400 });

    const [coupon] = await db.select().from(coupons)
      .where(and(eq(coupons.code, code.toUpperCase()), eq(coupons.isActive, true)))
      .limit(1);

    if (!coupon) return NextResponse.json({ error: 'Invalid coupon code' }, { status: 404 });

    if (coupon.usageLimit) {
      const [usage] = await db.select({ count: sql`count(*)::int` }).from(orders).where(and(eq(orders.couponCode, coupon.code), sql`${orders.status} <> 'cancelled'`));
      if (usage.count >= coupon.usageLimit) return NextResponse.json({ error: 'This coupon has reached its usage limit' }, { status: 400 });
    }

    if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
      return NextResponse.json({ error: 'This coupon has expired' }, { status: 400 });
    }

    if (coupon.minOrderAmount && subtotal < Number(coupon.minOrderAmount)) {
      return NextResponse.json({
        error: `Minimum order amount is ₹${coupon.minOrderAmount}`
      }, { status: 400 });
    }

    const discountValue = coupon.type === 'percent'
      ? (subtotal * Number(coupon.value)) / 100
      : Math.min(Number(coupon.value), subtotal);

    return NextResponse.json({ coupon, discount: discountValue });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to validate coupon' }, { status: 500 });
  }
}
