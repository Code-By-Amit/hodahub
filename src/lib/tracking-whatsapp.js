/**
 * Status-aware WhatsApp tracking message generator for Admin Order Share.
 * Produces structured templates mirroring the store's WhatsApp order style.
 */

const STAGE_LABELS = {
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  shipped: 'Shipped / In Transit',
  picked_up: 'Picked Up by Courier',
  manifested: 'Shipment Booked',
  packed: 'Packed & Ready',
  confirmed: 'Confirmed',
  exception: 'Delivery Update / Action Needed',
  cancelled: 'Cancelled',
  pending: 'Order Received',
};

/**
 * Resolves the highest-signal live shipment stage from courier status, scan events, and order status.
 */
export function normalizeTrackingStage({
  orderStatus = '',
  courierStatus = '',
  statusType = '',
  statusInstructions = '',
  events = [],
} = {}) {
  const orderStat = String(orderStatus || '').trim().toLowerCase();
  const courierStat = String(courierStatus || '').trim().toLowerCase();
  const instructions = String(statusInstructions || '').trim().toLowerCase();
  const combinedLive = `${courierStat} ${instructions}`.trim();
  const latestEventStatus = Array.isArray(events) && events.length > 0
    ? String(events[events.length - 1]?.status || '').toLowerCase()
    : '';

  if (orderStat === 'cancelled') return 'cancelled';

  if (
    String(statusType || '').toUpperCase() === 'RT' ||
    /return|rto|undelivered|not delivered|delivery failed|cancel/.test(combinedLive)
  ) {
    return 'exception';
  }

  if (orderStat === 'delivered' || /^(delivered|dl)$/.test(courierStat)) {
    return 'delivered';
  }

  if (/out for delivery|\bofd\b/.test(combinedLive) || /out for delivery/.test(latestEventStatus)) {
    return 'out_for_delivery';
  }

  if (/in[ -]?transit|dispatched|on the way/.test(combinedLive) || orderStat === 'shipped') {
    return 'shipped';
  }

  if (/picked[ -]?up|shipment picked/.test(combinedLive)) {
    return 'picked_up';
  }

  if (/manifested|booked/.test(combinedLive)) {
    return 'manifested';
  }

  if (orderStat === 'packed') return 'packed';
  if (orderStat === 'confirmed') return 'confirmed';
  return 'pending';
}

function formatInr(value) {
  const num = Number(value || 0);
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Generates a live WhatsApp share message tailored to the shipment's real-time status.
 *
 * @param {Object} params
 * @param {Object} params.order - Order database record
 * @param {string} [params.customerName] - Resolved customer display name
 * @param {Array} [params.items] - Order items array
 * @param {string} params.trackingUrl - Full HodaHub tracking URL
 * @param {Object} [params.trackingInfo] - Live tracking API payload
 * @param {string} [params.storeName] - Store name (defaults to HodaHub)
 * @returns {{ stage: string, stageLabel: string, message: string }}
 */
export function buildTrackingWhatsAppMessage({
  order = {},
  customerName,
  items = [],
  trackingUrl = '',
  trackingInfo = null,
  storeName = 'HodaHub',
} = {}) {
  const liveCourierStatus = trackingInfo?.courierStatus || order.courierStatus || '';
  const stage = normalizeTrackingStage({
    orderStatus: trackingInfo?.orderStatus || order.status,
    courierStatus: liveCourierStatus,
    statusType: trackingInfo?.statusType,
    statusInstructions: trackingInfo?.statusInstructions,
    events: trackingInfo?.events,
  });

  const name = (customerName || order.guestName || 'Valued Customer').trim();
  const shortOrderId = order.id ? String(order.id).slice(0, 8).toUpperCase() : 'ORDER';
  const courierName = trackingInfo?.courierProvider || order.courierProvider || 'Delhivery';
  const awb = trackingInfo?.awbNumber || order.awbNumber || '';
  const etaRaw = trackingInfo?.expectedDeliveryDate;
  const etaValid = etaRaw && !Number.isNaN(Date.parse(etaRaw)) && stage !== 'delivered' && stage !== 'exception';

  const isCodPending =
    String(order.paymentMethod || '').toLowerCase() === 'cod' &&
    !['paid', 'refunded'].includes(String(order.paymentStatus || '').toLowerCase());

  const codDue = isCodPending
    ? Math.max(
        0,
        Number(order.totalAmount || 0) -
          (order.codAdvancePaidAt ? Number(order.codAdvanceAmount || 0) : 0)
      )
    : 0;

  const itemSummary = Array.isArray(items) && items.length > 0
    ? items
        .map((it) => `• ${it.productName || it.name || 'Item'} × ${it.quantity || 1}`)
        .join('\n')
    : '';

  const stageTemplates = {
    out_for_delivery: {
      header: `🚚 *Out for Delivery — ${storeName}*`,
      intro: `Great news! Your order is *Out for Delivery* today.\nPlease keep your phone reachable for the delivery partner.`,
    },
    delivered: {
      header: `✅ *Order Delivered — ${storeName}*`,
      intro: `Your order has been *Delivered*! We hope you love your purchase.\nLet us know if you need any help or unboxing support.`,
    },
    shipped: {
      header: `📦 *Order Shipped & In Transit — ${storeName}*`,
      intro: `Your order has been shipped and is currently *In Transit* towards your city!`,
    },
    picked_up: {
      header: `📦 *Order Picked Up — ${storeName}*`,
      intro: `Your order has been *Picked Up* by ${courierName} and will be dispatched shortly.`,
    },
    manifested: {
      header: `🏷️ *Shipment Booked — ${storeName}*`,
      intro: `Your shipment has been booked with ${courierName} and is awaiting courier pickup.`,
    },
    packed: {
      header: `📦 *Order Packed & Ready — ${storeName}*`,
      intro: `Your order is freshly *Packed* and getting ready for dispatch!`,
    },
    confirmed: {
      header: `✅ *Order Confirmed — ${storeName}*`,
      intro: `Thank you! Your order is *Confirmed* and is being prepared by our team.`,
    },
    exception: {
      header: `⚠️ *Delivery Update Needed — ${storeName}*`,
      intro: `Courier reported an update on your shipment. Please check the live tracking details or reply here so we can assist immediately.`,
    },
    cancelled: {
      header: `❌ *Order Update — ${storeName}*`,
      intro: `Your order status has been updated to *Cancelled*. Please reach out if you have any questions.`,
    },
    pending: {
      header: `🛍️ *Order Received — ${storeName}*`,
      intro: `Thank you for ordering with *${storeName}*! Here are your live order tracking details.`,
    },
  };

  const tpl = stageTemplates[stage] || stageTemplates.pending;
  const stageLabel = liveCourierStatus || STAGE_LABELS[stage] || 'Processing';

  const lines = [
    tpl.header,
    '----------------------------------',
    `Hi *${name}*,`,
    '',
    tpl.intro,
    '',
    `*Order ID:* #${shortOrderId}`,
    `*Live Status:* ${stageLabel}`,
  ];

  if (awb) {
    lines.push(`*Courier:* ${courierName}`);
    lines.push(`*AWB Number:* ${awb}`);
  }

  if (etaValid) {
    const etaFormatted = new Date(etaRaw).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    lines.push(`*Expected Delivery:* ${etaFormatted}`);
  }

  if (isCodPending && codDue > 0) {
    lines.push(`*Cash Due on Delivery:* ${formatInr(codDue)}`);
  } else if (String(order.paymentStatus || '').toLowerCase() === 'paid') {
    lines.push(`*Payment Status:* Paid ✅`);
  }

  if (itemSummary) {
    lines.push('', '*Items:*', itemSummary);
  }

  if (trackingUrl) {
    lines.push('', '📍 *Track Live Updates Here:*', trackingUrl);
  }

  lines.push('----------------------------------', `Thank you for shopping with *${storeName}*!`);

  return {
    stage,
    stageLabel,
    message: lines.join('\n'),
  };
}
