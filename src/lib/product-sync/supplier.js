import axios from 'axios';
import { load } from 'cheerio';
import { lookup } from 'node:dns/promises';
import { Agent } from 'node:https';
import { BlockList } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { SyncError } from './config.js';

export const SUPPLIER = 'https://timeskeepers.in';
export const SITEMAP = `${SUPPLIER}/wp-sitemap.xml`;
export const CATALOG_ARCHIVES = ['sunglasses', 'belts', 'ladies-watch', 'mens-watch']
  .map((slug) => `${SUPPLIER}/product-category/${slug}/`).concat(`${SUPPLIER}/shop/`);
const imagePaths = {
  'timeskeepers.in': /^\/wp-content\/uploads\/(?!wc-logs\/|woocommerce_uploads\/)/i,
  'cdn.cartpe.in': /^\/images\/(?:gallery(?:_[a-z]+)?|products)\//i,
  'assets.jdwebshop.com': /^\/products\/images\/[a-z0-9_-]+\.(?:jpe?g|png|webp|gif|avif)$/i,
};
const blocked = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 3],
]) blocked.addSubnet(address, prefix, 'ipv4');

const httpsAgent = new Agent({
  keepAlive: true,
  family: 4,
  lookup(host, options, callback) {
    lookup(host, { all: true, family: 4 }).then((addresses) => {
      if (!addresses.length || addresses.some(({ address }) => blocked.check(address, 'ipv4'))) {
        callback(new Error('Supplier DNS did not resolve to public IPv4 addresses.'));
        return;
      }
      if (options.all) callback(null, addresses);
      else callback(null, addresses[0].address, 4);
    }, callback);
  },
});

function httpsUrl(value) {
  try {
    const url = new URL(value, SUPPLIER);
    if (typeof value === 'string' && value.length <= 700 && url.protocol === 'https:' &&
      !url.port && !url.username && !url.password && !/%(?:2f|5c)/i.test(url.pathname)) return url;
  } catch {
    return null;
  }
  return null;
}

export function productUrl(value) {
  const url = httpsUrl(value);
  if (!url || !['timeskeepers.in', 'www.timeskeepers.in'].includes(url.hostname) ||
    !/^\/product\/[a-z0-9_%.-]+\/?$/i.test(url.pathname)) return null;
  return `${SUPPLIER}${url.pathname.replace(/\/$/, '')}/`;
}

export function sitemapUrl(value) {
  const url = httpsUrl(value);
  return url?.origin === SUPPLIER && /^\/wp-sitemap(?:-posts-product-\d+)?\.xml$/.test(url.pathname) &&
    !url.search && !url.hash ? url.href : null;
}

export function catalogPageUrl(value) {
  const url = httpsUrl(value);
  if (url?.origin !== SUPPLIER || url.search || url.hash) return null;
  const archive = CATALOG_ARCHIVES.find((base) => url.href.startsWith(base));
  if (!archive) return null;
  const suffix = url.href.slice(archive.length);
  return !suffix || /^page\/[1-9]\d{0,4}\/$/.test(suffix) ? url.href : null;
}

export function brandTagUrl(value) {
  const url = httpsUrl(value);
  return url?.origin === SUPPLIER && !url.search && !url.hash &&
    /^\/product-tag\/[a-z0-9][a-z0-9-]{0,80}\/$/.test(url.pathname) ? url.href : null;
}

export function imageUrl(value) {
  let url = httpsUrl(value);
  if (url?.hostname === 'images.weserv.nl' && url.pathname === '/') {
    const original = url.searchParams.get('url');
    url = original && httpsUrl(original.startsWith('https://') ? original : `https://${original}`);
  }
  if (!url || url.search || !Object.hasOwn(imagePaths, url.hostname) ||
    !imagePaths[url.hostname].test(url.pathname) || !/\.(?:jpe?g|png|webp|gif|avif)$/i.test(url.pathname)) return null;
  url.hash = '';
  return url.href;
}

export function supplierReader(requestDelay, deadline = Infinity) {
  let lastRequest = -Infinity;
  let requestTurn = Promise.resolve();
  let backoff;
  function waitForRequest() {
    const turn = requestTurn.then(async () => {
      if (backoff) throw backoff;
      const wait = Math.max(0, requestDelay - (performance.now() - lastRequest));
      if (Date.now() + wait + 750 >= deadline) throw new SyncError('Worker time slice ended.', 503, 1);
      if (wait > 0) await delay(Math.ceil(wait));
      if (backoff) throw backoff;
      if (deadline - Date.now() < 750) throw new SyncError('Worker time slice ended.', 503, 1);
      lastRequest = performance.now();
    });
    requestTurn = turn.catch(() => {});
    return turn;
  }
  return async (url, kind = 'html') => {
    const media = kind === 'image' || kind === 'embed';
    const allowed = media ? imageUrl(url) : kind === 'xml' ? sitemapUrl(url)
      : kind === 'catalog' ? catalogPageUrl(url) : kind === 'brand' ? brandTagUrl(url) : productUrl(url);
    if (allowed !== url) throw new SyncError('Source URL is outside the approved catalog.');
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    const storefrontOrigin = kind === 'embed' && /^https?:\/\//.test(appUrl || '') && URL.canParse(appUrl)
      ? new URL(appUrl).origin : null;
    for (let attempt = 0; attempt < 2; attempt++) {
      await waitForRequest();
      try {
        const response = await axios.get(url, {
          httpsAgent, proxy: false, maxRedirects: 0,
          timeout: Math.min(6500, deadline - Date.now()),
          signal: AbortSignal.timeout(Math.floor(Math.min(7000, deadline - Date.now()))),
          maxContentLength: media ? 5_000_000 : 2_500_000,
          responseType: media ? 'arraybuffer' : 'text',
          headers: { 'User-Agent': 'HodaHub-CatalogSync/1.0', Accept: media ? 'image/*' : '*/*',
            ...(storefrontOrigin ? { Referer: `${storefrontOrigin}/` } : {}) },
        });
        const type = response.headers['content-type'] || '';
        if (!(media ? /^image\/(jpeg|png|webp|gif|avif)\b/i : kind === 'xml' ? /xml/i : /text\/html/i).test(type)) {
          throw new SyncError('Supplier returned an unexpected content type.');
        }
        return response.data;
      } catch (error) {
        if (error instanceof SyncError) throw error;
        const status = error.response?.status;
        const header = error.response?.headers?.['retry-after'];
        const retrySeconds = header && (/^\d+$/.test(header) ? Number(header) : (Date.parse(header) - Date.now()) / 1000);
        if (status === 429 || retrySeconds > 0) {
          const retryAfter = Math.max(60, Math.ceil(retrySeconds) || 0);
          if (!backoff || retryAfter > backoff.retryAfter) {
            backoff = new SyncError('Supplier requested a pause. The job is backed off.', 429, retryAfter);
          }
          throw backoff;
        }
        const transient = !status || status >= 500;
        if (transient && !attempt && Date.now() + 1800 < deadline) {
          await delay(1200 + Math.floor(Math.random() * 400));
          continue;
        }
        throw new SyncError(status ? `Supplier returned HTTP ${status}.` : 'Supplier request timed out or failed.', transient ? 503 : 422);
      }
    }
  };
}

export function parseSitemap(xml, index) {
  const $ = load(xml, { xml: true });
  const root = index ? 'sitemapindex' : 'urlset';
  if (!$(root).length) throw new SyncError('Supplier sitemap format changed.');
  const records = $(`${root} > ${index ? 'sitemap' : 'url'} > loc`).map((_, node) => $(node).text().trim()).get();
  const urls = records.map(index ? sitemapUrl : productUrl);
  const selected = index ? urls.filter((url) => url && url !== SITEMAP) : urls;
  if (!selected.length || selected.some((url) => !url)) throw new SyncError('Supplier product sitemap is empty or contains invalid URLs.');
  return [...new Set(selected)];
}

function clean(value, max = 250) {
  return typeof value === 'string' ? load(value, null, false).root().text().replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function money(value) {
  const number = Number(value);
  return (typeof value === 'number' || typeof value === 'string' && /^\d+(?:\.\d{1,2})?$/.test(value)) &&
    number > 0 && number < 100_000_000 ? number.toFixed(2) : null;
}

function typeIs(node, type) {
  return [node?.['@type']].flat().includes(type);
}

export function parseProduct(html, requested) {
  const $ = load(html);
  const nodes = $('script[type="application/ld+json"]').toArray().flatMap((node) => {
    try {
      return [JSON.parse($(node).text())].flat().flatMap((value) => value?.['@graph'] || [value]);
    } catch {
      return [];
    }
  });
  const product = nodes.find((node) => typeIs(node, 'Product') || typeIs(node, 'ProductGroup'));
  const canonical = productUrl(product?.url || $('link[rel=canonical]').attr('href') || requested);
  const name = clean(product?.name || $('h1.product_title').first().text(), 500);
  if (!name || !canonical) throw new SyncError('Product name or canonical URL is missing.');
  const main = $('.product[id^="product-"]').first();
  const id = $('body').attr('class')?.match(/(?:^|\s)postid-(\d+)(?:\s|$)/)?.[1] ||
    main.attr('id')?.match(/^product-(\d+)$/)?.[1] || null;
  const classes = (main.attr('class') || '').split(/\s+/);
  const termsFromClass = (prefix) => classes.filter((name) => name.startsWith(prefix))
    .map((name) => name.slice(prefix.length)).filter((slug) => /^[a-z0-9][a-z0-9-]{0,100}$/.test(slug));
  const offer = [product?.offers].flat().find((node) => node?.priceCurrency === 'INR' && money(node.price));
  const selling = money(offer?.price);
  const regular = money([offer?.priceSpecification].flat().find((node) =>
    node?.priceCurrency === 'INR' && /(?:^|\/)ListPrice$/.test(node?.priceType || ''))?.price);
  const paths = nodes.find((node) => typeIs(node, 'BreadcrumbList'))?.itemListElement;
  const breadcrumbs = (Array.isArray(paths) ? paths : []).map((node) => ({
    href: node?.item?.['@id'] || node?.item, label: node?.item?.name || node?.name,
  }));
  const parseCategory = ({ href, label }) => {
    const url = httpsUrl(href);
    const path = url?.pathname.match(/^\/product-category\/((?:[a-z0-9_-]+\/)*[a-z0-9_-]+)\/?$/i)?.[1];
    const name = clean(label);
    return url?.origin === SUPPLIER && path && name ? [{ name, slug: path.split('/').at(-1) }] : [];
  };
  const structuredCategories = breadcrumbs.flatMap(parseCategory);
  const categoryTerms = (structuredCategories.length ? structuredCategories : $('.woocommerce-breadcrumb a[href]')
    .toArray().flatMap((node) => parseCategory({ href: $(node).attr('href'), label: $(node).text() }))).slice(0, 6);
  const categories = categoryTerms.map(({ name }) => name);
  const specs = $('.woocommerce-product-attributes tr').toArray().slice(0, 24).map((row) => ({
    label: clean($(row).find('th').text(), 80), value: clean($(row).find('td').text()),
  })).filter(({ label, value }) => label && value);
  const variations = [];
  const rawVariations = $('form.variations_form').attr('data-product_variations');
  if (rawVariations && rawVariations.length <= 500_000) {
    try {
      const values = JSON.parse(rawVariations);
      if (Array.isArray(values)) for (const item of values.slice(0, 30)) {
        variations.push({
          id: Number.isSafeInteger(item.variation_id) ? item.variation_id : null,
          sku: clean(item.sku, 100) || null,
          attributes: Object.entries(item.attributes || {}).slice(0, 10).map(([key, value]) => [clean(key, 80), clean(value, 100)]),
          selling: money(item.display_price), regular: money(item.display_regular_price),
          inStock: typeof item.is_in_stock === 'boolean' ? item.is_in_stock : null,
        });
      }
    } catch {
      // WooCommerce can defer variation data to a private request.
    }
  }
  const options = $('[data-addon-price], .wc-pao-addon-field[data-price], .wapf-input[data-wapf-price]').toArray()
    .slice(0, 20).flatMap((node) => {
      const field = $(node);
      const label = clean(field.attr('data-label') || field.attr('aria-label') || field.closest('label').text() || field.text(), 150);
      const rawPrice = field.attr('data-addon-price') ?? field.attr('data-price') ?? field.attr('data-wapf-price');
      const price = rawPrice && Number(rawPrice) === 0 ? '0.00' : money(rawPrice);
      return label && price !== null ? [{ label, price }] : [];
    });
  for (const node of $('.summary .tkbx label.tkbx-t').toArray().slice(0, 12)) {
    const option = $(node);
    const id = option.find('input[name="tk_box"]').attr('value');
    const label = clean(option.find('.tkbx-n').text(), 150);
    const included = id === '0' && /^included$/i.test(option.find('.tkbx-free').text().trim());
    const amount = option.find('.tkbx-p .amount').first().text().trim();
    const price = included ? '0.00' : /^₹\s*\d[\d,]*(?:\.\d{1,2})?$/.test(amount) ? money(amount.replace(/[₹,\s]/g, '')) : null;
    if (label && /^\d+$/.test(id || '') && price !== null) {
      options.push({ id, label, price, included, image: imageUrl(option.find('img').attr('src')) });
    }
  }
  const brand = clean(product?.brand?.name || (typeof product?.brand === 'string' ? product.brand : '') ||
    $('.product_meta a[rel=tag][href*="/product-brand/"]').first().text() ||
    specs.find(({ label }) => /^brand$/i.test(label))?.value) || null;
  const gallery = $('.woocommerce-product-gallery__image').map((_, node) => {
    const slide = $(node);
    const image = slide.find('img').first();
    return [slide.find('a[href]').first().attr('href'), image.attr('data-large_image'),
      image.attr('data-src'), image.attr('src')].map(imageUrl).find(Boolean) || null;
  }).get();
  const rawImages = [
    ...gallery,
    ...[product?.image].flat().map((item) => item?.url || item?.contentUrl || item),
    $('meta[property="og:image"]').attr('content'),
  ].filter((value) => typeof value === 'string');
  const availability = offer?.availability?.match(/\/(InStock|OutOfStock|BackOrder|PreOrder|Discontinued)$/)?.[1] || null;
  return {
    id, canonical, key: id ? `wc:${id}` : canonical, name, brand, categories, categoryTerms,
    categorySlugs: termsFromClass('product_cat-'), tags: termsFromClass('product_tag-'),
    description: clean(product?.description || $('.woocommerce-Tabs-panel--description').text() ||
      $('.woocommerce-product-details__short-description').text(), 4000),
    sku: clean(product?.sku || $('.product_meta .sku').first().text(), 150) || null,
    model: clean(product?.model?.name || (typeof product?.model === 'string' ? product.model : '') ||
      specs.find(({ label }) => /^(?:model(?: no\.?| number)?)$/i.test(label))?.value, 150) || null,
    selling, regular, availability, specs, variations, options,
    images: [...new Set(rawImages.map(imageUrl).filter(Boolean))].slice(0, 8),
  };
}
