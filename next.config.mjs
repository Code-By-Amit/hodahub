/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ['nontragical-untaxing-laurette.ngrok-free.dev'],
  reactCompiler: true,
  async headers() {
    return [{ source: '/track-order/:path*', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }, { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }, { key: 'Cache-Control', value: 'no-store' }] }];
  },
  images: {
    loader: 'custom',
    loaderFile: './src/lib/image-loader.js',
    remotePatterns: [
      { protocol: 'https', hostname: 'timeskeepers.in', pathname: '/wp-content/uploads/**', search: '' },
      { protocol: 'https', hostname: 'cdn.cartpe.in', pathname: '/images/**', search: '' },
      { protocol: 'https', hostname: 'assets.jdwebshop.com', pathname: '/products/images/*', search: '' },
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
      }
    ],
  },
};

export default nextConfig;
