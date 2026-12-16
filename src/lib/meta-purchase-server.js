import { isIP } from 'node:net';
import { after } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from './db/index.js';
import { orderItems } from './db/schema.js';
import redis from './redis.js';
import { getClientIP } from './rateLimit.js';
import { META_PIXEL_ID, purchaseEventId } from './purchase-tracking.js';

const DEDUPE_SECONDS = 48 * 60 * 60;
const validClickCookie = (value) => typeof value === 'string' && value.length <= 300 &&
  /^fb\.\d+\.\d+\.[\w.-]+$/.test(value);

export function queueMetaPurchase(request, order, tracking, eventTime = order.createdAt) {
  const token = process.env.META_CONVERSIONS_API_TOKEN;
  if (!token || !/^\d+$/.test(META_PIXEL_ID) || tracking?.consent !== 'granted') return;
  const timestamp = Math.floor(new Date(eventTime).getTime() / 1000);
  const age = Math.floor(Date.now() / 1000) - timestamp;
  if (!Number.isFinite(age) || age < 0 || age >= DEDUPE_SECONDS) return;
  const userAgent = request.headers.get('user-agent');
  if (!userAgent) return;
  const clientIP = getClientIP(request);
  const eventSourceUrl = new URL('/checkout', request.url).href;
  const eventId = purchaseEventId(order.id);
  const dedupeKey = `meta:capi:${META_PIXEL_ID}:${eventId}`;

  after(async () => {
    let claimed = false;
    try {
      claimed = await redis.set(dedupeKey, '1', 'EX', DEDUPE_SECONDS, 'NX') === 'OK';
      if (!claimed) return;
      const items = await db.select({
        productId: orderItems.productId,
        quantity: orderItems.quantity,
        price: orderItems.priceAtPurchase,
      }).from(orderItems).where(eq(orderItems.orderId, order.id));
      const contents = items.filter(({ productId }) => productId)
        .map(({ productId, quantity, price }) => ({ id: productId, quantity, item_price: Number(price) }));
      const response = await fetch(`https://graph.facebook.com/v27.0/${META_PIXEL_ID}/events`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({
          data: [{
            event_name: 'Purchase',
            event_time: timestamp,
            event_id: eventId,
            action_source: 'website',
            event_source_url: eventSourceUrl,
            user_data: {
              client_user_agent: userAgent,
              ...(isIP(clientIP) && clientIP !== '127.0.0.1' ? { client_ip_address: clientIP } : {}),
              ...(validClickCookie(tracking.fbp) ? { fbp: tracking.fbp } : {}),
              ...(validClickCookie(tracking.fbc) ? { fbc: tracking.fbc } : {}),
            },
            custom_data: {
              currency: 'INR',
              value: Number(order.totalAmount),
              content_type: 'product',
              content_ids: contents.map(({ id }) => id),
              contents,
              num_items: items.reduce((count, { quantity }) => count + quantity, 0),
            },
          }],
        }),
      });
      const result = await response.json();
      if (!response.ok || result.events_received !== 1) {
        console.warn('[Meta Purchase] Event rejected', { status: response.status, code: result.error?.code });
        await redis.del(dedupeKey);
      }
    } catch (error) {
      if (claimed) await redis.del(dedupeKey).catch(() => {});
      console.warn('[Meta Purchase] Delivery failed', { name: error.name });
    }
  });
}
