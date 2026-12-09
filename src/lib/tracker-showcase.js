/**
 * Pure recommendation selection and combination helpers for the customer Tracking Page showcase.
 */

export const DEFAULT_TRACKER_SHOWCASE = {
  isEnabled: true,
  mode: 'hybrid',
  autoStrategy: 'smart_mix',
  badgeText: '⚡ WHILE YOU WAIT FOR YOUR PARCEL',
  heading: 'Upgrade Your Wrist Game Before Delivery! ⌚🔥',
  subheading:
    'Customer-favorite timepieces & trending bestsellers handpicked for you. Tap any watch to explore!',
  ctaLabel: 'Explore Full Store',
  ctaUrl: '/products',
  categoryId: null,
  maxItems: 8,
  manualProductIds: [],
};

export const TRACKER_COPY_PRESETS = [
  {
    id: 'wrist_game',
    label: 'Watch Drop Hook',
    badgeText: '⚡ WHILE YOU WAIT FOR YOUR PARCEL',
    heading: 'Upgrade Your Wrist Game Before Delivery! ⌚🔥',
    subheading:
      'Customer-favorite timepieces & trending bestsellers handpicked for you. Tap any watch to explore!',
    ctaLabel: 'Explore Full Store',
    ctaUrl: '/products',
  },
  {
    id: 'vip_bestsellers',
    label: 'VIP Bestsellers',
    badgeText: '💎 TRENDING RIGHT NOW',
    heading: 'Most Ordered Watches Loved by HodaHub Buyers 👀',
    subheading:
      'Fast-moving luxury classics selling out this week. Check current deals & grab a second piece!',
    ctaLabel: 'Shop Best Sellers',
    ctaUrl: '/products?sort=best-sellers',
  },
  {
    id: 'limited_deals',
    label: 'Flash Value Hook',
    badgeText: '🔥 EXCLUSIVE WATCH PICKS',
    heading: 'Spot Your Next Signature Watch Today ✨',
    subheading:
      'Curated fresh arrivals and all-time top-rated watches ready for express dispatch.',
    ctaLabel: 'View New Arrivals',
    ctaUrl: '/products?sort=newest',
  },
];

/**
 * Fisher-Yates shuffle returning a new array.
 */
export function shuffleItems(list = [], rng = Math.random) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Ranks & selects automatic showcase products according to the selected strategy.
 */
export function selectAutoProducts(candidates = [], strategy = 'smart_mix', maxItems = 8, rng = Math.random) {
  if (!Array.isArray(candidates) || candidates.length === 0 || maxItems <= 0) {
    return [];
  }

  const ordered = [...candidates].sort((a, b) => {
    const salesA = Math.max(Number(a.unitsSold || 0), Number(a.totalSales || 0));
    const salesB = Math.max(Number(b.unitsSold || 0), Number(b.totalSales || 0));
    const bestA = a.isBestSeller ? 1 : 0;
    const bestB = b.isBestSeller ? 1 : 0;
    const rateA = Number(a.ratingAvg || 0);
    const rateB = Number(b.ratingAvg || 0);
    const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;

    switch (strategy) {
      case 'best_sellers':
        return bestB - bestA || salesB - salesA || rateB - rateA || dateB - dateA;
      case 'most_ordered':
        return salesB - salesA || bestB - bestA || rateB - rateA || dateB - dateA;
      case 'latest':
        return dateB - dateA || bestB - bestA;
      case 'random_top':
        return bestB * 5 + salesB - (bestA * 5 + salesA) || dateB - dateA;
      case 'smart_mix':
      default: {
        const discountRatioA = a.discountPrice && Number(a.price) > 0
          ? (Number(a.price) - Number(a.discountPrice)) / Number(a.price)
          : 0;
        const discountRatioB = b.discountPrice && Number(b.price) > 0
          ? (Number(b.price) - Number(b.discountPrice)) / Number(b.price)
          : 0;
        const scoreA = bestA * 25 + salesA * 3 + rateA * 4 + discountRatioA * 10;
        const scoreB = bestB * 25 + salesB * 3 + rateB * 4 + discountRatioB * 10;
        return scoreB - scoreA || dateB - dateA;
      }
    }
  });

  if (strategy === 'random_top') {
    const topPool = ordered.slice(0, Math.max(maxItems * 3, 24));
    return shuffleItems(topPool, rng).slice(0, maxItems);
  }

  if (strategy === 'smart_mix') {
    // Keep #1-2 top anchors when possible, add variety from top 2.5x tier so tracker stays fresh on every visit
    const poolSize = Math.max(maxItems * 2, 16);
    const topPool = ordered.slice(0, poolSize);
    if (topPool.length <= maxItems) return shuffleItems(topPool, rng);
    const anchored = topPool.slice(0, Math.min(2, maxItems));
    const rotating = shuffleItems(topPool.slice(anchored.length), rng).slice(0, maxItems - anchored.length);
    return [...anchored, ...rotating];
  }

  return ordered.slice(0, maxItems);
}

/**
 * Combines manual picks and automatic picks according to mode ('auto' | 'manual' | 'hybrid').
 */
export function mergeShowcaseProducts({
  mode = 'hybrid',
  maxItems = 8,
  manualProducts = [],
  autoProducts = [],
} = {}) {
  const limit = Math.max(1, Math.min(24, Number(maxItems) || 8));

  if (mode === 'manual') {
    return manualProducts.slice(0, limit);
  }

  if (mode === 'auto') {
    return autoProducts.slice(0, limit);
  }

  // Hybrid: manual items appear first in admin-specified order, remaining slots filled by auto picks
  const seen = new Set();
  const combined = [];

  for (const item of manualProducts) {
    if (combined.length >= limit) break;
    if (item?.id && !seen.has(item.id)) {
      seen.add(item.id);
      combined.push(item);
    }
  }

  for (const item of autoProducts) {
    if (combined.length >= limit) break;
    if (item?.id && !seen.has(item.id)) {
      seen.add(item.id);
      combined.push(item);
    }
  }

  return combined;
}
