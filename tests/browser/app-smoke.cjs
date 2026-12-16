const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((file) => fs.existsSync(file)) });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', (error) => { console.error('Browser error at ' + page.url() + ': ' + error.message); errors.push(error.message); });
    const id = '00000000-0000-4000-8000-000000000001';
    const product = { id, name: 'Fixture Watch', slug: 'fixture-watch', price: '500.00', discountPrice: null, images: [], stock: 5, isActive: true, isOutOfStock: false, codAvailable: true, brand: 'Casio', reviewCount: 0, ratingAvg: 0 };
    const brands = [{ id: 'c', slug: 'casio', name: 'Casio' }, { id: 's', slug: 'seiko', name: 'Seiko' }];
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      let data = {};
      if (url.pathname === '/api/auth/me') data = { user: null };
      else if (url.pathname === '/api/settings') data = { settings: { codEnabled: true, shippingFee: '50.00', minFreeShipping: '2000.00', whatsappNumber: '', storeName: 'HodaHub' } };
      else if (url.pathname === '/api/categories') data = { categories: [{ id, name: 'Watches', slug: 'watches' }], allCategories: [{ id, name: 'Watches', slug: 'watches' }] };
      else if (url.pathname === '/api/brands') data = { brands };
      else if (url.pathname === '/api/products') data = { products: [product], pagination: { page: 1, limit: 12, total: 1, totalPages: 1 } };
      else if (url.pathname === '/api/products/check-availability') data = { unavailableItems: [], results: { [id]: { available: true, stock: 5 } } };
      else if (url.pathname === '/api/payment/create-order') data = { orderId: id, accessCode: 'fixture-access', isCod: true, requiresAdvance: false, totalAmount: 550 };
      else if (url.pathname === '/api/orders/' + id) data = { order: { id, guestName: 'Test Customer', guestEmail: 'test@example.com', shippingAddress: { line1: '1 Test Road', city: 'Delhi', state: 'Delhi', pincode: '110001', phone: '9876543210' }, status: 'pending', paymentStatus: 'pending', paymentMethod: 'cod', totalAmount: '550.00', shippingCharge: '50.00', returnStatus: 'none', createdAt: new Date().toISOString() }, items: [{ id, productName: product.name, quantity: 1, priceAtPurchase: '500.00', addons: [] }], history: [] };
      await route.fulfill({ json: data });
    });
    await page.route('https://api.postalpincode.in/**', (route) => route.fulfill({ json: [{ Status: 'Success', PostOffice: [{ District: 'Delhi', State: 'Delhi' }] }] }));
    await page.route('https://checkout.razorpay.com/**', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
    await page.route('https://www.googletagmanager.com/**', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
    await page.route(/https:\/\/[^/]*(?:google-analytics|facebook)\.com\//, (route) => route.abort());
    await page.route('https://connect.facebook.net/**', (route) => route.fulfill({
      contentType: 'text/javascript',
      body: `
        window.metaTestEvents = [];
        window.fbq.callMethod = function (...args) {
          if (args[0] === 'consent') window.metaTestConsent = args[1];
          if (args[0] === 'track' && window.metaTestConsent === 'grant') window.metaTestEvents.push(args);
        };
        for (const args of window.fbq.queue.splice(0)) window.fbq.callMethod(...args);
      `,
    }));
    const base = process.env.APP_TEST_URL || 'http://127.0.0.1:3001';
    await page.goto(base + '/login');
    const country = page.getByRole('combobox', { name: 'Country Dial Code' });
    await country.waitFor();
    await page.evaluate(() => { document.documentElement.style.fontSize = '24px'; });
    await country.click();
    await page.getByRole('option', { name: '+91', exact: true }).waitFor();
    assert.equal(await page.locator('main').evaluate((node) => node.scrollWidth <= node.clientWidth), true, 'Large-font auth panel must not overflow horizontally');
    assert.equal(await page.locator('input[type="tel"]').evaluate((node) => node.getBoundingClientRect().right <= innerWidth), true, 'Phone field stays inside the mobile viewport');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await page.goto(base + '/products');
    await page.getByRole('heading', { name: 'Fixture Watch', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Casio', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Seiko', exact: true }).check();
    await page.getByRole('button', { name: /Apply filters/ }).click();
    await page.waitForURL(/brand=casio%2Cseiko/);
    await page.getByRole('button', { name: 'Add to Cart', exact: true }).click();
    await page.reload();
    await page.getByRole('heading', { name: 'Fixture Watch', exact: true }).waitFor();
    await page.goto(base + '/cart');
    await page.getByRole('link', { name: 'Fixture Watch', exact: true }).first().waitFor();
    await page.goto(base + '/checkout');
    await page.getByRole('button', { name: 'Accept', exact: true }).click();
    await page.waitForFunction(() => window.metaTestConsent === 'grant');
    await page.getByRole('button', { name: 'Continue as Guest', exact: true }).click();
    await page.getByPlaceholder('Full Name *', { exact: true }).fill('Test Customer');
    await page.getByPlaceholder('Email Address (for order tracking) *', { exact: true }).fill('test@example.com');
    await page.locator('input[type="tel"]').first().fill('9876543210');
    await page.getByPlaceholder('Address Line 1 *', { exact: true }).fill('1 Test Road');
    await page.locator('input[maxlength="6"]').first().fill('110001');
    await page.getByPlaceholder('City *', { exact: true }).fill('Delhi');
    await page.getByPlaceholder('State *', { exact: true }).fill('Delhi');
    await page.locator('input[value="cod"]').check();
    await page.getByRole('button', { name: /Place COD Order/ }).click();
    await page.waitForURL(/\/orders\/.*accessCode=fixture-access/);
    const purchases = await page.evaluate(() => window.metaTestEvents.filter((entry) => entry[1] === 'Purchase'));
    assert.equal(purchases.length, 1);
    assert.equal(purchases[0][2].value, 550);
    assert.equal(purchases[0][2].currency, 'INR');
    assert.equal(purchases[0][3].eventID, 'purchase_' + id);
    await page.waitForFunction(() => window.metaTestConsent === 'revoke');
    await page.getByRole('link', { name: /Invoice/ }).click();
    await page.getByText('Official Purchase Invoice', { exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('accessCode'), 'fixture-access');
    assert.deepEqual(errors, []);
    fs.mkdirSync('test-results', { recursive: true });
    await page.screenshot({ path: path.resolve('test-results/app-guest-invoice.png'), fullPage: true });
    await page.goBack();
    await page.waitForURL(/\/orders\/.*accessCode=fixture-access/);
    await page.goBack();
    await page.waitForFunction(() => window.metaTestConsent === 'grant');
    console.log('PASS: actual production app with mocked APIs — filter URL, persistent cart reload, guest COD checkout, guest order redirect and invoice access, no browser errors. No live API writes performed.');
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
