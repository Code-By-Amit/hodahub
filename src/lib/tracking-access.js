import { createHmac, timingSafeEqual } from 'node:crypto';

// Derive a separate tracking-only token, never exposing the guest order access code in new links.
export function createTrackingToken(savedCode, orderId) {
  if (typeof savedCode !== 'string' || !savedCode || typeof orderId !== 'string') return null;
  return createHmac('sha256', savedCode).update(`tracking:${orderId}`).digest('hex');
}

export function canAccessTrackingLink(savedCode, orderId, suppliedCode) {
  if (typeof suppliedCode !== 'string' || !/^[a-f0-9]{64}$/i.test(suppliedCode)) return false;
  const expected = createTrackingToken(savedCode, orderId);
  return Boolean(expected) && timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(suppliedCode, 'hex'));
}
