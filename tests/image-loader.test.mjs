import test from 'node:test';
import assert from 'node:assert/strict';
import imageLoader, { isCloudinaryUpload } from '../src/lib/image-loader.js';
import { canOptimizeOnServer, imageOptimizationMode } from '../src/lib/image-policy.mjs';

test('requests responsive Cloudinary images directly', () => {
  const src = 'https://res.cloudinary.com/example/image/upload/v123/products/watch.webp';
  assert.equal(imageLoader({ src, width: 384 }), 'https://res.cloudinary.com/example/image/upload/f_auto,q_auto,c_limit,w_384/v123/products/watch.webp');
  assert.match(imageLoader({ src, width: 750 }), /w_750\//);
});

test('preserves other image sources and signed Cloudinary URLs', () => {
  for (const src of ['/logo.png', 'https://images.unsplash.com/photo.jpg', 'https://res.cloudinary.com/example/image/upload/s--signed--/v123/watch.jpg']) {
    assert.equal(imageLoader({ src, width: 384 }), src);
  }
});

test('Railway enables hybrid optimisation while existing Vercel deployments remain direct', () => {
  assert.equal(imageOptimizationMode({ RAILWAY_ENVIRONMENT_ID: 'example' }), 'hybrid');
  assert.equal(imageOptimizationMode({ VERCEL_ENV: 'production' }), 'direct');
  assert.equal(imageOptimizationMode({ RAILWAY_ENVIRONMENT_ID: 'example', NEXT_PUBLIC_IMAGE_OPTIMIZATION_MODE: 'direct' }), 'direct');
  assert.equal(imageOptimizationMode({ NEXT_PUBLIC_IMAGE_OPTIMIZATION_MODE: 'hybrid' }), 'hybrid');
});

test('native optimisation accepts supported supplier assets and keeps Cloudinary direct', () => {
  for (const src of ['/logof.png', 'https://timeskeepers.in/wp-content/uploads/2026/12/watch.webp',
    'https://cdn.cartpe.in/images/products/watch.jpg', 'https://assets.jdwebshop.com/products/images/watch.jpg',
    'https://images.unsplash.com/photo.jpg?w=200']) assert.equal(canOptimizeOnServer(src), true, src);
  for (const src of ['https://timeskeepers.in/wp-admin/image.jpg', 'https://timeskeepers.in/wp-content/uploads/watch.jpg?token=123',
    'https://assets.jdwebshop.com/products/images/nested/watch.jpg', 'http://timeskeepers.in/wp-content/uploads/watch.jpg',
    'https://res.cloudinary.com/example/image/upload/watch.jpg', 'https://127.0.0.1/watch.jpg',
    '//untrusted.example/watch.jpg', 'https://timeskeepers.in:444/wp-content/uploads/watch.jpg']) assert.equal(canOptimizeOnServer(src), false, src);
  assert.equal(isCloudinaryUpload('https://res.cloudinary.com/example/image/upload/v123/watch.jpg'), true);
  assert.equal(isCloudinaryUpload('https://res.cloudinary.com/example/image/upload/s--signed--/v123/watch.jpg'), false);
});
