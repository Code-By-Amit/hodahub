// Run against a local production build in hybrid mode, or set IMAGE_TEST_MODE=direct.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');

(async () => {
  const base = process.env.APP_TEST_URL || 'http://127.0.0.1:3001';
  const hybrid = process.env.IMAGE_TEST_MODE !== 'direct';
  const original = fs.readFileSync('public/logof.png');
  const endpoint = new URL('/_next/image?url=%2Flogof.png&w=256&q=75', base);
  if (hybrid) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(endpoint, { headers: { Accept: 'image/webp' } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/webp');
      assert.ok((await response.arrayBuffer()).byteLength < original.byteLength);
      if (attempt === 1) assert.equal(response.headers.get('x-nextjs-cache'), 'HIT');
    }
    const blocked = await fetch(new URL('/_next/image?url=https%3A%2F%2F127.0.0.1%2Fimage.jpg&w=256&q=75', base));
    assert.equal(blocked.status, 400);
  } else {
    const unused = await fetch(endpoint);
    assert.equal(unused.status, 404, 'Direct mode should leave the native optimiser disabled.');
  }

  const sources = [
    ['Cloudinary watch', 'https://res.cloudinary.com/example/image/upload/v123/watch.jpg'],
    ['Supplier watch', 'https://timeskeepers.in/wp-content/uploads/2026/12/watch.jpg'],
    ['Fallback watch', 'https://timeskeepers.in/wp-content/uploads/2026/12/fallback.jpg'],
    ['External watch', 'https://example.test/watch.jpg'],
  ];
  const products = sources.map(([name, src], index) => ({ id: String(index), slug: `watch-${index}`, name, images: [src],
    price: '500.00', stock: 10, isActive: true, isOutOfStock: false, codAvailable: true, ratingAvg: 0, reviewCount: 0 }));
  const browser = await chromium.launch({ headless: true, executablePath: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((file) => fs.existsSync(file)) });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/**', (route) => {
      const pathname = new URL(route.request().url()).pathname;
      const data = pathname === '/api/products' ? { products, pagination: { page: 1, limit: 30, total: products.length, totalPages: 1 } }
        : pathname === '/api/auth/me' ? { user: null } : pathname === '/api/categories' ? { categories: [] }
          : pathname === '/api/brands' ? { brands: [] } : pathname === '/api/settings' ? { settings: { storeName: 'HodaHub' } } : {};
      return route.fulfill({ json: data });
    });
    const serveFixture = (route) => route.fulfill({ contentType: 'image/png', body: original });
    await page.route('https://res.cloudinary.com/**', serveFixture);
    await page.route('https://timeskeepers.in/**', serveFixture);
    await page.route('https://example.test/**', serveFixture);
    // Mock remote optimisation responses so the browser test never downloads supplier images.
    let failedOptimization = false;
    await page.route('**/_next/image?**', (route) => {
      const src = new URL(route.request().url()).searchParams.get('url');
      if (src === sources[2][1]) {
        failedOptimization = true;
        return route.fulfill({ status: 502, body: '' });
      }
      return serveFixture(route);
    });
    await page.goto(base + '/products');
    for (const [name] of sources) await page.getByRole('img', { name, exact: true }).waitFor();
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.product-card img')).every((img) => img.complete && img.naturalWidth > 0));
    const current = async (name) => new URL(await page.getByRole('img', { name, exact: true }).evaluate((img) => img.currentSrc));
    const cloudinary = await current(sources[0][0]);
    assert.equal(cloudinary.hostname, 'res.cloudinary.com');
    assert.match(cloudinary.pathname, /f_auto,q_auto,c_limit,w_\d+/);
    const supplier = await current(sources[1][0]);
    if (hybrid) {
      assert.equal(supplier.pathname, '/_next/image');
      assert.equal(supplier.searchParams.get('url'), sources[1][1]);
    } else assert.equal(supplier.href, sources[1][1]);
    assert.equal(failedOptimization, hybrid);
    assert.equal((await current(sources[2][0])).href, sources[2][1]);
    assert.equal((await current(sources[3][0])).href, sources[3][1]);
    assert.deepEqual(errors, []);
    console.log(hybrid ? 'PASS: native WebP compression and cache hit, blocked private URL, direct Cloudinary transformation, supplier optimisation, direct fallback, and unlisted origin delivery.' : 'PASS: direct mode preserves Cloudinary and supplier image delivery with the native optimiser disabled.');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
