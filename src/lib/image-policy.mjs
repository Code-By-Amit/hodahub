// Keep the browser's routing policy and Next.js server allowlist in sync.
export const serverImagePatterns = [
  { protocol: 'https', hostname: 'timeskeepers.in', port: '', pathname: '/wp-content/uploads/**', search: '' },
  { protocol: 'https', hostname: 'cdn.cartpe.in', port: '', pathname: '/images/**', search: '' },
  { protocol: 'https', hostname: 'assets.jdwebshop.com', port: '', pathname: '/products/images/*', search: '' },
  { protocol: 'https', hostname: 'images.unsplash.com', port: '', pathname: '/**' },
  { protocol: 'https', hostname: 'lh3.googleusercontent.com', port: '', pathname: '/**' },
];

export function imageOptimizationMode(env = process.env) {
  if (env.NEXT_PUBLIC_IMAGE_OPTIMIZATION_MODE === 'hybrid') return 'hybrid';
  if (env.NEXT_PUBLIC_IMAGE_OPTIMIZATION_MODE === 'direct') return 'direct';
  return env.RAILWAY_ENVIRONMENT_ID ? 'hybrid' : 'direct';
}

export function canOptimizeOnServer(src) {
  // Static imports and local files use the default Next.js loader.
  if (typeof src === 'object' && src !== null) return true;
  if (typeof src !== 'string' || !src) return false;
  if (src.startsWith('/') && !src.startsWith('//') && !src.includes('\\')) return true;

  if (!URL.canParse(src)) return false;
  const url = new URL(src);
  if (url.username || url.password || url.port || url.protocol !== 'https:') return false;

  return serverImagePatterns.some((pattern) => {
    if (url.hostname !== pattern.hostname || (pattern.search !== undefined && url.search !== pattern.search)) return false;
    const nested = pattern.pathname.endsWith('**');
    const prefix = pattern.pathname.slice(0, nested ? -2 : -1);
    if (!url.pathname.startsWith(prefix)) return false;
    return nested || !url.pathname.slice(prefix.length).includes('/');
  });
}
