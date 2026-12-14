import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { PgDialect } from 'drizzle-orm/pg-core';
import sharp from 'sharp';
import axios from 'axios';
import { setTimeout as delay } from 'node:timers/promises';
import { storageResult, SyncError, syncConfig, syncContinuationUrl } from '../src/lib/product-sync/config.js';
import { resolveImages } from '../src/lib/product-sync/images.js';
import { matchManualProduct } from '../src/lib/product-sync/matching.js';
import { parseCatalogPage, resolveTaggedBrand } from '../src/lib/product-sync/catalog.js';
import { CATALOG_ARCHIVES, imageUrl, parseProduct, productUrl, SITEMAP, supplierReader } from '../src/lib/product-sync/supplier.js';

const pg = new PGlite();
const dialect = new PgDialect();
let measuredBytes = 20_000_000;
let storageOffline = false;
const adapter = (connection) => ({
  execute: async (query) => {
    const { sql, params } = dialect.sqlToQuery(query);
    if (sql.includes('sum(pg_database_size(')) {
      if (storageOffline) throw new Error('Storage measurement unavailable');
      return { rows: [{ bytes: String(measuredBytes), databases: 1 }] };
    }
    return connection.query(sql, params);
  },
  transaction: (work) => pg.transaction((tx) => work(adapter(tx))),
});
globalThis.drizzleDbV2 = adapter(pg);
process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:1/product_sync_test';
const { dashboard, report, reviewDuplicate, startJob, stopJob } = await import('../src/lib/product-sync/jobs.js');
const { runProductSync } = await import('../src/lib/product-sync/runner.js');
const admin = { id: '00000000-0000-4000-8000-000000000001', name: 'Test admin' };
const config = { ...syncConfig(), direct: true, fallbackCategory: 'watches', batch: 10 };
const start = { dryRun: false, sampleSize: 8, includeBoxes: true };
const url = (slug) => `https://timeskeepers.in/product/${slug}/`;
const shard = 'https://timeskeepers.in/wp-sitemap-posts-product-1.xml';
const gallery = 'https://cdn.cartpe.in/images/gallery_md/fixture.jpg';
let logo;

function product(slug, id, {
  name = slug, price = '1000.00', availability = 'InStock', brand = 'Fixture Brand', categoryPath = [],
  box = { id: '25', name: 'Wooden Box', price: '400.00' },
} = {}) {
  const json = { '@type': 'Product', name, brand: brand ? { name: brand } : undefined, sku: `SKU-${id}`,
    url: url(slug), description: 'Clean &amp; readable', image: gallery.replace('fixture', slug), offers: {
      priceCurrency: 'INR', price, availability: `https://schema.org/${availability}`,
      priceSpecification: [{ priceCurrency: 'INR', price: '2500', priceType: 'https://schema.org/ListPrice' }],
    } };
  const breadcrumbs = { '@type': 'BreadcrumbList', itemListElement: categoryPath.map(({ name, path }, index) => ({
    position: index + 1, item: { name, '@id': `https://timeskeepers.in/product-category/${path}/` },
  })) };
  return `<html><body class="postid-${id}"><script type="application/ld+json">${JSON.stringify({ '@graph': [json, breadcrumbs] })}</script>
    <div class="summary"><div class="tkbx"><label class="tkbx-t"><input name="tk_box" value="0">
    <span class="tkbx-n">Normal Box</span><span class="tkbx-free">Included</span></label>
    <label class="tkbx-t"><input name="tk_box" value="${box.id}"><span class="tkbx-n">${box.name}</span>
    <span class="tkbx-p"><span class="amount">₹${box.price}</span></span></label></div></div></body></html>`;
}

function catalog(items, fail = new Set()) {
  return async (address, kind) => {
    if (address === SITEMAP) return `<sitemapindex><sitemap><loc>${shard}</loc></sitemap></sitemapindex>`;
    if (address === shard) return `<urlset>${Object.keys(items).map((slug) => `<url><loc>${url(slug)}</loc></url>`).join('')}</urlset>`;
    if (kind === 'image' || kind === 'embed') return logo;
    const slug = new URL(address).pathname.split('/')[2];
    if (fail.has(slug)) {
      const { SyncError } = await import('../src/lib/product-sync/config.js');
      throw new SyncError('Supplier returned HTTP 503.', 503);
    }
    return items[slug];
  };
}

before(async () => {
  await pg.exec(await readFile(new URL('../drizzle/0000_puzzling_robin_chapel.sql', import.meta.url), 'utf8'));
  await pg.exec(`
    CREATE TABLE IF NOT EXISTS brands (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, slug text NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS category_relations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      category_id uuid NOT NULL REFERENCES categories, parent_id uuid NOT NULL REFERENCES categories, UNIQUE (category_id, parent_id));
    ALTER TABLE products ADD COLUMN IF NOT EXISTS product_link text;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS show_on_home boolean DEFAULT true;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS is_best_seller boolean DEFAULT false;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS cod_available boolean DEFAULT true;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS is_out_of_stock boolean DEFAULT false;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS brand_id uuid REFERENCES brands;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS brand text;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS specifications jsonb DEFAULT '[]';
    CREATE TABLE IF NOT EXISTS addons (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text, price numeric, is_free boolean, is_active boolean DEFAULT true);
    CREATE TABLE IF NOT EXISTS product_addons (product_id uuid REFERENCES products, addon_id uuid REFERENCES addons,
      price_override numeric, is_free_override boolean, UNIQUE (product_id, addon_id));
    INSERT INTO users (id, name, email, password_hash, role)
      VALUES ('${admin.id}', 'Test admin', 'admin@example.test', 'fixture', 'admin');
    INSERT INTO categories (name, slug) VALUES ('Watches', 'watches');
  `);
  await pg.exec(await readFile(new URL('../drizzle/0006_product_sync.sql', import.meta.url), 'utf8'));
  logo = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#354238' } }).jpeg().toBuffer();
});
after(() => pg.close());

async function run(action, input, read, options = config) {
  const job = await startJob(admin, action, input, options);
  await runProductSync({ config: options, read });
  return report(job.id, 1);
}

test('parses stable IDs, INR offers, boxes and source image URLs without guessing', () => {
  const extracted = parseProduct(product('first', 45), url('first'));
  assert.equal(extracted.key, 'wc:45');
  assert.equal(extracted.description, 'Clean & readable');
  assert.equal(extracted.regular, '2500.00');
  assert.equal(extracted.options.find(({ id }) => id === '25').price, '400.00');
  assert.equal(extracted.options[0].included, true);
  assert.equal(productUrl('https://www.timeskeepers.in/product/first?from=ads'), url('first'));
  assert.equal(imageUrl('https://images.weserv.nl/?url=cdn.cartpe.in%2Fimages%2Fgallery_md%2Ffixture.jpg&w=800'), gallery);
  assert.equal(imageUrl(`${gallery}?token=abc`), null);
  assert.equal(imageUrl('https://images.weserv.nl/?url=127.0.0.1%2Fimage.jpg'), null);
  assert.equal(productUrl('https://timeskeepers.in.evil.example/product/first'), null);
});

test('extracts allowed direct assets from supplier gallery links and lazy image attributes', () => {
  const first = 'https://assets.jdwebshop.com/products/images/1781609362_fBt4FU.webp';
  const second = 'https://assets.jdwebshop.com/products/images/1781609366_v3x3wJ.webp';
  const wrapped = (value) => `https://images.weserv.nl/?url=${encodeURIComponent(new URL(value).host + new URL(value).pathname)}&w=1000`;
  const html = `<h1 class="product_title">Gallery watch</h1>
    <figure class="woocommerce-product-gallery__image"><a href="${wrapped(first)}"><img data-src="${wrapped(first)}"></a></figure>
    <figure class="woocommerce-product-gallery__image"><img data-large_image="${second}"></figure>
    <figure class="woocommerce-product-gallery__image"><img data-large_image="https://assets.jdwebshop.com/other/private.webp"></figure>`;
  assert.deepEqual(parseProduct(html, url('gallery-watch')).images, [first, second]);
  assert.equal(imageUrl('https://assets.jdwebshop.com/products/images/file.webp?token=abc'), null);
});

test('manual duplicate matching flags weak matches and links exact source URLs', () => {
  const source = parseProduct(product('source', 1, { name: 'Shared watch name' }), url('source'));
  const candidate = { id: 'A', name: source.name, brand: source.brand, images: [gallery], specifications: [] };
  assert.deepEqual(matchManualProduct(source, [candidate]), { candidates: ['A'] });
  assert.equal(matchManualProduct(source, [{ ...candidate, productLink: url('source') }]).match.id, 'A');
});

test('validates image bytes, reuses direct URLs and deduplicates Cloudinary uploads', async () => {
  const alternate = gallery.replace('fixture', 'identical');
  const urls = [gallery, alternate];
  let uploads = 0;
  const upload = async (_, hash) => {
    uploads++;
    return { url: `https://res.cloudinary.com/test/image/upload/${hash}.webp`, reused: false };
  };
  const common = { urls, read: async () => logo, config, deadline: Infinity, lookupHash: async () => null, upload };
  const direct = await resolveImages(common);
  assert.deepEqual(direct.images, [gallery]);
  const copied = await resolveImages({ ...common, config: { copy: true } });
  assert.equal(copied.images.length, 1);
  assert.equal(uploads, 1);
  const reused = await resolveImages({ ...common, config: { copy: true }, lookupHash: async (key) => copied.assets.get(key) });
  assert.equal(reused.counts.reusedCloudinary, 1);
  await resolveImages({ ...common, config: { copy: true }, dryRun: true });
  assert.equal(uploads, 1);
  const invalid = await resolveImages({ ...common, read: async () => Buffer.from('not an image') });
  assert.equal(invalid.images.length, 0);
  const hotlinkFallback = await resolveImages({
    ...common, config: { direct: true, copy: true },
    read: async (_, kind) => kind === 'embed' ? Buffer.from('blocked') : logo,
  });
  assert.equal(hotlinkFallback.counts.externalImages, 0);
  assert.equal(hotlinkFallback.counts.uploadedImages, 1);
});

test('worker continuation targets HodaHub HTTPS directly and rejects unsafe origins', () => {
  for (const appUrl of ['http://hodahub.in', 'https://hodahub.in', 'https://www.hodahub.in']) {
    assert.equal(syncContinuationUrl(appUrl)?.href, 'https://www.hodahub.in/api/cron/product-sync');
  }
  assert.equal(syncContinuationUrl('https://example.test')?.href, 'https://example.test/api/cron/product-sync');
  for (const appUrl of [undefined, 'invalid', 'http://example.test', 'https://user:password@hodahub.in']) {
    assert.equal(syncContinuationUrl(appUrl), null);
  }
});

test('parallel supplier requests share a start gap and queued requests respect a supplier pause', async (t) => {
  const starts = [];
  let active = 0;
  let peak = 0;
  const supplierGet = t.mock.method(axios, 'get', async () => {
    starts.push(performance.now());
    peak = Math.max(peak, ++active);
    await delay(100);
    active--;
    return { headers: { 'content-type': 'image/jpeg' }, data: logo };
  });
  const read = supplierReader(60);
  await Promise.all([read(gallery, 'embed'), read(gallery, 'embed'), read(gallery, 'embed')]);
  assert.ok(peak > 1);
  assert.ok(starts.slice(1).every((start, i) => start - starts[i] >= 59));

  supplierGet.mock.mockImplementation(async () => {
    throw Object.assign(new Error('Too many requests'), { response: { status: 429, headers: { 'retry-after': '90' } } });
  });
  supplierGet.mock.resetCalls();
  const limited = supplierReader(60);
  const results = await Promise.allSettled([limited(gallery, 'embed'), limited(gallery, 'embed')]);
  assert.equal(supplierGet.mock.callCount(), 1);
  assert.ok(results.every(result => result.status === 'rejected' && result.reason.retryAfter === 90));
});

test('image verification caps concurrent downloads and preserves product gallery order', async () => {
  const urls = ['red', 'green', 'blue'].map(color => gallery.replace('fixture', color));
  let active = 0;
  let peak = 0;
  const imagesByUrl = new Map(await Promise.all(urls.map(async (url, index) => [
    url, await sharp({ create: { width: 8, height: 8, channels: 3, background: ['red', 'green', 'blue'][index] } }).jpeg().toBuffer(),
  ])));
  const result = await resolveImages({
    urls, config: { direct: true, imageConcurrency: 2 }, deadline: Infinity,
    read: async url => {
      peak = Math.max(peak, ++active);
      await delay(url === urls[0] ? 80 : 10);
      active--;
      return imagesByUrl.get(url);
    },
  });
  assert.equal(peak, 2);
  assert.deepEqual(result.images, urls);
});

test('runs dry-run, import, repeat, new stock and price refresh against isolated PostgreSQL', async () => {
  const first = { alpha: product('alpha', 1, { name: 'Alpha stainless watch' }) };
  const dryOnly = { ...config, direct: false, copy: false };
  assert.equal((await dashboard(1, dryOnly)).authorized, true);
  assert.equal((await dashboard(1, dryOnly)).imageEnabled, false);
  await assert.rejects(startJob(admin, 'start', start, dryOnly), /image delivery mode/);
  const dry = await run('start', { ...start, dryRun: true }, catalog(first), dryOnly);
  assert.equal(dry.job.status, 'completed');
  assert.equal(dry.job.counts.planned, 1);
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM products')).rows[0].n, 0);
  await assert.rejects(startJob(admin, 'resume', { jobId: dry.job.id }, dryOnly), /Use Sync Products/);
  await assert.rejects(startJob(admin, 'retry', { jobId: dry.job.id }, dryOnly), /Use Sync Products/);
  const imported = await run('start', start, catalog(first));
  assert.equal(imported.job.status, 'completed');
  assert.equal(imported.job.counts.imported, 1);
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM product_addons')).rows[0].n, 1);
  const draft = (await pg.query('SELECT * FROM products')).rows[0];
  assert.equal(draft.is_active, false);
  assert.equal(draft.stock, 0);
  assert.equal(draft.discount_price, '1000.00');
  const repeat = await run('start', start, catalog(first));
  assert.equal(repeat.job.counts.skipped, 1);
  await pg.query("UPDATE products SET name = 'Local title', discount_price = 999, stock = 12 WHERE id = $1", [draft.id]);
  const newer = { alpha: product('alpha', 1, { name: 'Alpha from supplier', price: '1500', availability: 'OutOfStock' }),
    beta: product('beta', 2, { name: 'Beta diver watch' }) };
  const updated = await run('start', start, catalog(newer));
  assert.equal(updated.job.counts.updated, 1);
  assert.equal(updated.job.counts.imported, 1);
  assert.equal(updated.job.counts.unavailable, 1);
  const local = (await pg.query('SELECT name, discount_price, stock FROM products WHERE id = $1', [draft.id])).rows[0];
  assert.deepEqual(local, { name: 'Local title', discount_price: '999.00', stock: 12 });
  const source = (await pg.query("SELECT snapshot FROM product_sync_sources WHERE source_key = 'wc:1'")).rows[0].snapshot;
  assert.equal(source.selling, '1500.00');
});

test('links reliable local products and supports review without creating duplicates', async () => {
  const addLocal = async (slug, name, link) => (await pg.query(`
    INSERT INTO products (name, slug, price, category_id, product_link)
    SELECT $1, $2, 500, id, $3 FROM categories WHERE slug = 'watches' RETURNING id
  `, [name, slug, link])).rows[0].id;
  await addLocal('existing-manual', 'Different local title', url('manual'));
  const uncertainId = await addLocal('uncertain-local', 'Uncertain candidate', null);
  const found = await run('start', start, catalog({
    manual: product('manual', 3),
    uncertain: product('uncertain', 4, { name: 'Uncertain candidate' }),
  }));
  assert.equal(found.job.counts.matched, 1);
  assert.equal(found.job.counts.duplicate, 1);
  await reviewDuplicate(found.job.id, found.entries[0].id, uncertainId, config);
  assert.equal((await report(found.job.id, 1)).entries[0].outcome, 'reviewed');
  const repeat = await run('start', start, catalog({ uncertain: product('uncertain', 4, { name: 'Uncertain candidate' }) }));
  assert.equal(repeat.job.counts.updated, 1);
  assert.equal(repeat.job.counts.imported, undefined);
});

test('persists stop, resume, stale lease recovery, and prevents simultaneous starts', async () => {
  const attempts = await Promise.allSettled([startJob(admin, 'start', start, config), startJob(admin, 'start', start, config)]);
  assert.equal(attempts.filter(({ status }) => status === 'fulfilled').length, 1);
  assert.equal(attempts.find(({ status }) => status === 'rejected').reason.status, 409);
  const id = attempts.find(({ status }) => status === 'fulfilled').value.id;
  assert.equal((await dashboard(1, config)).active.id, id);
  await stopJob(id);
  assert.equal((await report(id, 1)).job.status, 'cancelled');
  await startJob(admin, 'resume', { jobId: id }, config);
  await pg.query("UPDATE product_sync_jobs SET status = 'running', lease = gen_random_uuid(), lease_until = now() - interval '1 second' WHERE id = $1", [id]);
  await runProductSync({ config, read: catalog({ afterstop: product('afterstop', 18) }) });
  assert.equal((await report(id, 1)).job.status, 'completed');
});

test('isolates transient failures, retries only eligible entries, and refuses missing fields', async () => {
  const items = { valid: product('valid', 50), retry: product('retry', 51), missing: product('missing', 52, { price: 'unknown' }) };
  const result = await run('start', start, catalog(items, new Set(['retry'])));
  assert.equal(result.job.status, 'errors');
  assert.equal(result.job.counts.imported, 1);
  assert.equal(result.job.counts.failed, 2);
  assert.equal(result.retryable, 1);
  const retried = await run('retry', { jobId: result.job.id }, catalog(items));
  assert.equal(retried.job.counts.discovered, 1);
  assert.equal(retried.job.counts.imported, 1);
  assert.equal((await report(result.job.id, 1)).retryable, 0);
});

test('stores admin-approved supplier image URLs without fetching them, including on retry', async () => {
  const noServerImageMode = { ...config, direct: false, copy: false };
  const items = { tidal: product('tidal', 553), alpine: product('alpine', 554) };
  const pageReadsOnly = read => (address, kind) => {
    assert.ok(kind !== 'image' && kind !== 'embed', 'Direct imports only fetch catalog pages');
    return read(address, kind);
  };
  const first = await run('start', { ...start, useSupplierImages: true },
    pageReadsOnly(catalog(items, new Set(['alpine']))), noServerImageMode);
  assert.equal(first.job.dryRun, false);
  assert.equal(first.job.counts.imported, 1);
  assert.equal(first.job.counts.externalImages, 1);
  assert.equal(first.retryable, 1);
  const retried = await run('retry', { jobId: first.job.id }, pageReadsOnly(catalog(items)), noServerImageMode);
  assert.equal(retried.job.counts.imported, 1);
  const [draft] = (await pg.query('SELECT images, is_active FROM products WHERE product_link = $1', [url('alpine')])).rows;
  assert.deepEqual(draft, { images: [gallery.replace('fixture', 'alpine')], is_active: false });
});

test('preloads the next product while preserving ordered source matching', async () => {
  const first = url('pipeline-first');
  const second = url('pipeline-second');
  let nextStarted = false;
  const read = catalog({
    'pipeline-first': product('pipeline-first', 9001),
    'pipeline-second': product('pipeline-second', 9001),
  });
  const result = await run('start', { ...start, dryRun: true }, async (address, kind) => {
    if (address === first) await delay(30);
    if (address === second) nextStarted = true;
    if (address === gallery.replace('fixture', 'pipeline-first')) assert.equal(nextStarted, true);
    return read(address, kind);
  });
  assert.equal(result.job.counts.planned, 1);
  assert.equal(result.job.counts.skipped, 1);
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM products WHERE product_link = $1', [second])).rows[0].n, 0);
});

test('direct imports can save a draft for manual review when no permitted image URL is available', async () => {
  const slug = 'manual-photo-review';
  const read = catalog({
    [slug]: product(slug, 9002).replace(gallery.replace('fixture', slug), 'https://example.test/unapproved.jpg'),
  });
  const result = await run('start', start, (address, kind) => {
    assert.ok(kind !== 'image' && kind !== 'embed');
    return read(address, kind);
  });
  assert.equal(result.job.counts.imported, 1);
  const [draft] = (await pg.query('SELECT images, is_active FROM products WHERE product_link = $1', [url(slug)])).rows;
  assert.deepEqual(draft, { images: [], is_active: false });
});

test('warns at 350 MB, stops before 400 MB, and fails closed when measurement is unavailable', async () => {
  assert.equal(storageResult(349_999_999, config).state, 'normal');
  assert.equal(storageResult(350_000_000, config).state, 'warning');
  assert.equal(storageResult(400_000_000, config).state, 'stop');
  measuredBytes = 350_000_000;
  assert.equal((await dashboard(1, config)).storage.state, 'warning');
  const job = await startJob(admin, 'start', start, config);
  measuredBytes = 399_000_000;
  await runProductSync({ config, read: catalog({ blocked: product('blocked', 60) }) });
  assert.equal((await report(job.id, 1)).job.status, 'storage_limit');
  await assert.rejects(startJob(admin, 'start', start, config), /safety limit/);
  measuredBytes = 20_000_000;
  const interrupted = await startJob(admin, 'start', start, config);
  storageOffline = true;
  await runProductSync({ config, read: catalog({ blocked: product('blocked', 60) }) });
  assert.equal((await report(interrupted.id, 1)).job.status, 'interrupted');
  await assert.rejects(startJob(admin, 'start', start, config), /could not be measured/);
  storageOffline = false;
});

test('creates and reuses published categories, brands and boxes with inactive drafts', async () => {
  const settings = {
    brand: 'Field & Co.',
    categoryPath: [
      { name: 'Field Collection', path: 'field-collection' },
      { name: 'Mechanical Field', path: 'field-collection/mechanical-field' },
    ],
    box: { id: '907', name: 'Field Display Box', price: '425.00' },
  };
  const items = {
    'field-silver': product('field-silver', 60, { ...settings, name: 'Silver Field Chronograph' }),
    'field-black': product('field-black', 61, { ...settings, name: 'Midnight Field Watch' }),
  };
  const parsed = parseProduct(items['field-silver'], url('field-silver'));
  assert.deepEqual(parsed.categoryTerms.map(({ slug }) => slug), ['field-collection', 'mechanical-field']);

  const dry = await run('start', { ...start, dryRun: true }, catalog(items), { ...config, batch: 1 });
  assert.equal(dry.job.counts.planned, 2);
  assert.equal(dry.job.counts.newCategories, 2);
  assert.equal(dry.job.counts.newBrands, 1);
  assert.equal(dry.job.counts.newBoxes, 1);
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM categories WHERE slug = 'mechanical-field'")).rows[0].n, 0);
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM brands WHERE slug = 'field-co'")).rows[0].n, 0);
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM addons WHERE name = 'Field Display Box'")).rows[0].n, 0);

  const imported = await run('start', start, catalog(items));
  assert.equal(imported.job.counts.imported, 2);
  assert.equal(imported.job.counts.newCategories, 2);
  assert.equal(imported.job.counts.newBrands, 1);
  assert.equal(imported.job.counts.newBoxes, 1);
  const links = (await pg.query(`
    SELECT p.is_active, c.slug AS category, parent.slug AS parent, b.slug AS brand, a.name AS box, pa.price_override::text AS box_price
    FROM products p JOIN categories c ON c.id = p.category_id
    JOIN category_relations cr ON cr.category_id = c.id JOIN categories parent ON parent.id = cr.parent_id
    JOIN brands b ON b.id = p.brand_id
    JOIN product_addons pa ON pa.product_id = p.id JOIN addons a ON a.id = pa.addon_id
    WHERE p.product_link LIKE '%/product/field-%' ORDER BY p.id
  `)).rows;
  assert.deepEqual(links, Array(2).fill({
    is_active: false, category: 'mechanical-field', parent: 'field-collection', brand: 'field-co',
    box: 'Field Display Box', box_price: '425.00',
  }));
  const repeat = await run('start', start, catalog({
    ...items,
    'field-green': product('field-green', 62, { ...settings, name: 'Forest Dial Mechanical' }),
  }));
  assert.equal(repeat.job.counts.skipped, 2);
  assert.equal(repeat.job.counts.imported, 1);
  assert.equal(repeat.job.counts.newCategories, 0);
  assert.equal(repeat.job.counts.newBrands, 0);
  assert.equal(repeat.job.counts.newBoxes, 0);
  assert.equal(repeat.job.counts.linkedBoxes, 1);
});

test('uses fallback for missing categories and reports ambiguous local records before writing', async () => {
  await pg.exec(`
    INSERT INTO categories (name, slug) VALUES ('Archive Series', 'archive-a'), ('Archive-Series', 'archive-b');
    INSERT INTO brands (name, slug) VALUES ('Ambiguous Brand', 'ambiguous-a'), ('Ambiguous-Brand', 'ambiguous-b');
    INSERT INTO addons (name, price, is_free) VALUES ('Clashing Box', 75, false), ('Clashing-Box', 85, false);
  `);
  const items = {
    'category-review': product('category-review', 63, {
      brand: 'Unwritten Brand', categoryPath: [{ name: 'Archive Series', path: 'archive-series' }],
    }),
    'brand-review': product('brand-review', 64, {
      brand: 'Ambiguous Brand', categoryPath: [{ name: 'Never Committed', path: 'never-committed' }],
    }),
    'box-review': product('box-review', 65, {
      box: { id: '908', name: 'Clashing Box', price: '85.00' },
    }),
    'missing-taxonomy': product('missing-taxonomy', 66, { brand: null }),
  };
  const result = await run('start', start, catalog(items));
  assert.equal(result.job.status, 'errors');
  assert.equal(result.job.counts.imported, 1);
  assert.equal(result.retryable, 3);
  assert.match(result.entries[0].reason, /Multiple HodaHub category/);
  assert.match(result.entries[1].reason, /Multiple HodaHub brand/);
  assert.match(result.entries[2].reason, /matches multiple add-ons/);
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM categories WHERE slug = 'never-committed'")).rows[0].n, 0);
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM brands WHERE slug = 'unwritten-brand'")).rows[0].n, 0);
  assert.deepEqual((await pg.query(`
    SELECT c.slug, p.brand_id FROM products p JOIN categories c ON c.id = p.category_id
    WHERE p.product_link = $1
  `, [url('missing-taxonomy')])).rows[0], { slug: 'watches', brand_id: null });
});

function archivePage(address, slugs, next = null) {
  const page = new URL(address).pathname.match(/\/page\/(\d+)\/$/)?.[1] || 1;
  return `<main><div class="products">${slugs.map((slug) => `<div class="product-small product type-product status-publish">
    <a href="${url(slug)}">${slug}</a></div>`).join('')}</div>
    <nav class="woocommerce-pagination"><span class="page-number current">${page}</span>
    ${next ? `<a class="next page-number" href="${next}">Next</a>` : ''}</nav>
    <label><input name="tk_brand[]" value="catalog-optics"> Catalog Optics <i>12</i></label>
    <label><input name="tk_brand[]" value="catalog-leather"> Catalog Leather <i>8</i></label>
    </main>`;
}

test('validates supplier pagination and reads explicit brand filter labels', () => {
  const root = CATALOG_ARCHIVES[0];
  assert.deepEqual(parseCatalogPage(archivePage(root, ['a-product'], `${root}page/2/`), root), {
    urls: [url('a-product')], next: `${root}page/2/`, brands: [['catalog-optics', 'Catalog Optics'], ['catalog-leather', 'Catalog Leather']],
  });
  assert.throws(() => parseCatalogPage(archivePage(root, ['a-product'], `${CATALOG_ARCHIVES[1]}page/2/`), root), /pagination changed/);
  assert.throws(() => parseCatalogPage(archivePage(root, ['a-product']), `${root}page/3/`), /different catalog page/);
});

test('resolves a corroborated supplier brand tag once and ignores generic classification tags', async () => {
  const calls = [];
  const read = async (address, kind) => {
    calls.push([address, kind]);
    return '<nav class="woocommerce-breadcrumb">Home / Products tagged “Marc Jacobs”</nav>';
  };
  const verified = new Map();
  const product = { name: 'Marc Jacobbs 1005 Flip Sunglass', tags: ['marc-jacobs', 'sunglass-men'] };
  assert.deepEqual(await Promise.all([
    resolveTaggedBrand(product, read, new Map(), verified), resolveTaggedBrand(product, read, new Map(), verified),
  ]), ['Marc Jacobs', 'Marc Jacobs']);
  assert.equal(await resolveTaggedBrand({ name: 'Automatic Watch', tags: ['automatic', 'watch-men'] }, read, new Map(), verified), null);
  assert.deepEqual(calls, [['https://timeskeepers.in/product-tag/marc-jacobs/', 'brand']]);
});

test('full local catalog resumes pagination, repairs linked imports, and publishes with safe homepage defaults', async () => {
  const old = 'full-catalog-existing';
  const active = 'full-catalog-previously-published';
  await run('start', start, catalog({ [old]: product(old, 9010, { brand: null }), [active]: product(active, 9017) }));
  const [original] = (await pg.query('SELECT id FROM products WHERE product_link = $1', [url(old)])).rows;
  await pg.query('UPDATE products SET is_active=true, stock=7, is_out_of_stock=false, show_on_home=true, is_best_seller=true WHERE product_link=$1', [url(active)]);
  await pg.query(`INSERT INTO categories (name, slug) VALUES ('Sunglasses', 'sunglasses'), ('Women''s Bags Collection', 'women-s-bags-collection') ON CONFLICT DO NOTHING`);
  const glasses = 'full-catalog-special-sunglasses';
  const belt = 'full-catalog-special-belt';
  const woman = 'full-catalog-special-ladies-watch';
  const man = 'full-catalog-special-mens-watch';
  const bag = 'full-catalog-special-bag';
  const manual = 'full-catalog-manual-link';
  await pg.query(`INSERT INTO products (name, slug, price, category_id, product_link, is_active, stock)
    SELECT 'Manual Catalog Product', $1, 250, id, $2, false, 3 FROM categories WHERE slug='watches'`, [manual, url(manual)]);
  const mockDetails = new Map([
    [old, [9010, 'mens-watch-2', 'catalog-optics']], [glasses, [9011, 'premium-sunglasses', 'catalog-optics']],
    [belt, [9012, 'belts', 'catalog-leather']], [woman, [9013, 'ladies-watch', 'catalog-optics']],
    [man, [9014, 'mens-watch-2', 'catalog-optics']], [bag, [9015, 'handbags', 'catalog-leather']],
    [manual, [9016, 'handbags', 'catalog-leather']], [active, [9017, 'mens-watch-2', 'catalog-optics']],
  ]);
  const [sunglasses, belts, ladies, men, shop] = CATALOG_ARCHIVES;
  const secondPage = `${sunglasses}page/2/`;
  const archives = new Map([
    [sunglasses, archivePage(sunglasses, [glasses], secondPage)],
    [secondPage, archivePage(secondPage, [glasses, woman])],
    [belts, archivePage(belts, [belt])], [ladies, archivePage(ladies, [woman])],
    [men, archivePage(men, [man, old])], [shop, archivePage(shop, [bag, glasses, manual])],
  ]);
  let unavailable = true;
  const calls = [];
  const read = async (address, kind) => {
    assert.notEqual(kind, 'image');
    assert.notEqual(kind, 'embed');
    assert.notEqual(kind, 'xml');
    if (kind === 'catalog') {
      calls.push(address);
      if (address === secondPage && unavailable) throw new SyncError('Supplier returned HTTP 503.', 503);
      return archives.get(address);
    }
    const item = new URL(address).pathname.split('/')[2];
    const details = mockDetails.get(item);
    if (!details) throw new SyncError('Supplier returned HTTP 404.');
    const [id, category, brand] = details;
    return product(item, id, { brand: null }).replace('</body>', `<div id="product-${id}"
      class="product product_cat-${category} product_tag-${brand} product_tag-watch-men"></div></body>`);
  };
  const input = { ...start, fullCatalog: true, localOnly: true };
  const job = await startJob(admin, 'start', input, config);
  assert.equal(job.localOnly, true);
  assert.equal((await runProductSync({ config, read })).state, 'idle');
  const [legacy] = (await pg.query('SELECT run_after > now() AS waiting, lease FROM product_sync_jobs WHERE id=$1', [job.id])).rows;
  assert.deepEqual(legacy, { waiting: true, lease: null });
  await runProductSync({ config, read, localWorker: true });
  assert.equal((await report(job.id, 1)).job.status, 'interrupted');
  assert.equal((await report(job.id, 1)).job.counts.catalogPages, 1);
  unavailable = false;
  await startJob(admin, 'resume', { jobId: job.id }, config);
  await runProductSync({ config, read, localWorker: true });
  const result = (await report(job.id, 1)).job;
  assert.equal(result.counts.catalogPages, 6);
  assert.equal(result.counts.imported, 5);
  assert.equal(result.counts.matched, 1);
  assert.equal(result.totalKnown, true);
  assert.equal(calls.filter((address) => address === sunglasses).length, 1);
  const records = (await pg.query(`SELECT p.id, p.slug, p.product_link, p.is_active, p.stock, p.show_on_home, p.is_best_seller, p.cod_available,
    c.slug AS category, b.slug AS brand FROM products p JOIN categories c ON c.id = p.category_id
    LEFT JOIN brands b ON b.id = p.brand_id WHERE p.product_link LIKE '%/full-catalog-%'`)).rows;
  assert.equal(records.length, 8);
  const byLink = new Map(records.map((row) => [row.product_link, row]));
  assert.equal(byLink.get(url(old)).id, original.id);
  for (const [item, category] of [[old, 'men-s-watch'], [man, 'men-s-watch'], [woman, 'ladies-watch'],
    [glasses, 'sunglasses'], [belt, 'belts'], [bag, 'women-s-bags-collection']]) {
    const row = byLink.get(url(item));
    assert.deepEqual([row.is_active, row.stock, row.show_on_home, row.is_best_seller, row.category, row.brand],
      [true, 10, false, false, category, item === belt || item === bag ? 'catalog-leather' : 'catalog-optics']);
  }
  assert.deepEqual([byLink.get(url(manual)).stock, byLink.get(url(manual)).is_active, byLink.get(url(manual)).category], [3, false, 'watches']);
  assert.deepEqual([byLink.get(url(active)).stock, byLink.get(url(active)).show_on_home, byLink.get(url(active)).is_best_seller],
    [7, false, true]);
  for (const item of [man, woman, glasses, belt, bag]) assert.equal(byLink.get(url(item)).cod_available, true);
  await pg.query(`UPDATE products SET is_active = false, stock = 5 WHERE id = $1`, [original.id]);
  const repeats = await startJob(admin, 'start', input, config);
  await runProductSync({ config, read, localWorker: true });
  assert.equal((await report(repeats.id, 1)).job.counts.imported || 0, 0);
  const [disabled] = (await pg.query(`SELECT is_active, stock FROM products WHERE id = $1`, [original.id])).rows;
  assert.deepEqual(disabled, { is_active: false, stock: 5 });
});

test('runs an optional eight-product public sample with local reporting only', {
  skip: process.env.PRODUCT_SYNC_LIVE_SAMPLE !== 'true',
}, async (context) => {
  const read = supplierReader(650);
  const before = (await pg.query('SELECT count(*)::int AS n FROM products')).rows[0].n;
  const job = await startJob(admin, 'start', { ...start, dryRun: true }, config);
  for (let n = 0; n < 12; n++) {
    await runProductSync({ config, read });
    const result = await report(job.id, 1);
    if (result.job.status === 'completed' || result.job.status === 'errors') {
      assert.equal(result.job.counts.discovered, 8);
      assert.equal(result.job.counts.processed, 8);
      assert.ok(result.job.counts.planned >= 1, JSON.stringify(result.entries));
      assert.equal((await pg.query('SELECT count(*)::int AS n FROM products')).rows[0].n, before);
      context.diagnostic(JSON.stringify(result.job.counts));
      return;
    }
    assert.equal(result.job.status, 'running', result.job.reason);
  }
  assert.fail('Public sample did not reach a terminal status.');
});
