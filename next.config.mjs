import { imageOptimizationMode, serverImagePatterns } from './src/lib/image-policy.mjs';

const imageMode = imageOptimizationMode();

/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ['nontragical-untaxing-laurette.ngrok-free.dev'],
  reactCompiler: true,
  env: { NEXT_PUBLIC_IMAGE_OPTIMIZATION_MODE: imageMode },
  async headers() {
    return [{ source: '/track-order/:path*', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }, { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }, { key: 'Cache-Control', value: 'no-store' }] }];
  },
  images: {
    ...(imageMode === 'direct' ? {
      loader: 'custom',
      loaderFile: './src/lib/image-loader.js',
      remotePatterns: [...serverImagePatterns, { protocol: 'https', hostname: 'res.cloudinary.com' }],
    } : {
      remotePatterns: serverImagePatterns,
      formats: ['image/webp'],
      minimumCacheTTL: 86400,
      maximumDiskCacheSize: 512_000_000,
      maximumResponseBody: 10_000_000,
      maximumRedirects: 0,
      dangerouslyAllowLocalIP: false,
    }),
  },
};

export default nextConfig;
