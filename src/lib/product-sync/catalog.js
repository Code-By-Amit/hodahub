import { load } from 'cheerio';
import { SyncError } from './config.js';
import { brandTagUrl, catalogPageUrl, CATALOG_ARCHIVES, productUrl, SUPPLIER } from './supplier.js';

const typeTag = /^(?:watch(?:es)?|sunglass(?:es)?|bag(?:s)?|belt(?:s)?|wallet(?:s)?|frame(?:s)?|perfume)(?:-(?:men|women|ladies|unisex|kids))?$/;
const genericTag = /^(?:automatic|quartz|mechanical|premium|chronograph|waterproof|new-arrivals|best-sellers|luxury|analog|digital|unbranded|other|unknown)$/;

function titleSupportsTag(title, slug) {
  const key = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
  const tag = key(slug);
  const prefix = key(title).slice(0, tag.length + 1);
  if (prefix.startsWith(tag)) return true;
  return tag.length >= 8 && [...prefix].some((_, i) => prefix.slice(0, i) + prefix.slice(i + 1) === tag);
}

export async function resolveTaggedBrand(product, read, cached, verified) {
  if (product.brand || !product.tags.some((tag) => typeTag.test(tag))) return product.brand;
  const candidates = product.tags.filter((tag) => !typeTag.test(tag) && !genericTag.test(tag) && titleSupportsTag(product.name, tag));
  if (candidates.length !== 1) return null;
  const [tag] = candidates;
  if (cached.has(tag)) return cached.get(tag);
  if (!verified.has(tag) && verified.size + cached.size < 160) {
    const address = brandTagUrl(`${SUPPLIER}/product-tag/${tag}/`);
    if (!address) return null;
    verified.set(tag, (async () => {
      try {
        const $ = load(await read(address, 'brand'));
        const label = $('.woocommerce-breadcrumb').first().text().match(/Products tagged [“"]([^”"]+)[”"]/i)?.[1]?.trim();
        return label && label.length <= 250 && label.toLowerCase().replace(/[^a-z0-9]/g, '') === tag.replace(/-/g, '')
          ? label : null;
      } catch (error) {
        if (error instanceof SyncError && !error.retryAfter && error.message !== 'Supplier returned HTTP 403.') return null;
        throw error;
      }
    })());
  }
  return await verified.get(tag) || null;
}

export function parseCatalogPage(html, address) {
  const $ = load(html);
  const products = new Map();
  for (const card of $('main .product-small.product.type-product, .products .product-small.product.type-product').toArray()) {
    const href = $(card).find('a[href*="/product/"]').first().attr('href');
    const url = productUrl(href);
    const classes = $(card).attr('class') || '';
    if (url) products.set(url, url);
    if (/\bstatus-publish\b/.test(classes) && !url) throw new SyncError('A supplier product card has no supported product URL.');
  }
  if (!products.size) throw new SyncError('The supplier catalog returned no readable product cards.');

  const archive = CATALOG_ARCHIVES.find((base) => address.startsWith(base));
  const page = Number(address.match(/\/page\/(\d+)\/$/)?.[1] || '1');
  const pagination = $('.woocommerce-pagination, .nav-pagination');
  const current = pagination.find('.page-number.current, [aria-current="page"]').first().text().replace(/[^0-9]/g, '');
  if (current && Number(current) !== page) throw new SyncError('The supplier returned a different catalog page than requested.');
  const nextLink = pagination.find('a.next[href]').first().attr('href') || $('link[rel="next"]').attr('href');
  const numbers = pagination.find('a.page-number').map((_, node) => Number($(node).text().replace(/[^0-9]/g, ''))).get();
  const numberedNext = pagination.find('a.page-number[href]').toArray().find((node) =>
    Number($(node).text().replace(/[^0-9]/g, '')) === page + 1);
  const advertised = nextLink || (numberedNext && $(numberedNext).attr('href'));
  const expected = `${archive}page/${page + 1}/`;
  if ((!advertised && numbers.some((num) => num > page)) || (advertised && catalogPageUrl(advertised) !== expected)) {
    throw new SyncError('The supplier catalog pagination changed.');
  }

  const brands = new Map();
  for (const input of $('input[name="tk_brand[]"]').toArray()) {
    const slug = $(input).attr('value');
    const label = $(input).closest('label').clone();
    label.find('input, i').remove();
    const name = label.text().replace(/\s+/g, ' ').trim().slice(0, 250);
    if (/^[a-z0-9][a-z0-9-]{0,80}$/.test(slug || '') && name) brands.set(slug, name);
  }
  return { urls: [...products.keys()], brands: [...brands.entries()], next: advertised ? expected : null };
}
