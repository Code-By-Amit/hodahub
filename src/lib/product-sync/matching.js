import { createHash } from 'node:crypto';
import { imageUrl, productUrl } from './supplier.js';

export function normalize(value) {
  return typeof value === 'string'
    ? value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '')
    : '';
}

export function sourceSnapshot(product, includeBoxes, direct) {
  return {
    name: product.name,
    brand: product.brand,
    categories: product.categories,
    descriptionHash: fingerprint(product.description),
    sku: product.sku,
    model: product.model,
    selling: product.selling,
    regular: product.regular,
    availability: product.availability,
    specs: product.specs,
    variations: product.variations,
    options: includeBoxes ? product.options : [],
    imagesHash: fingerprint(product.images),
    imageDelivery: direct ? 'direct' : 'copy',
  };
}

export function fingerprint(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function matchManualProduct(source, products) {
  const direct = products.filter((product) => productUrl(product.productLink) === source.canonical);
  if (direct.length === 1) return { match: direct[0] };
  if (direct.length > 1) return { candidates: direct.map(({ id }) => id).slice(0, 10) };

  const sku = normalize(source.sku);
  const model = normalize(source.model);
  const brand = normalize(source.brand);
  const name = normalize(source.name);
  const images = new Set(source.images);
  const candidates = [];
  const strong = [];
  const stem = name.slice(0, 28);
  const variantLabels = /^(?:dialcolou?r|strapcolou?r|strapmaterial|bandcolou?r|bandmaterial|variant)$/;
  for (const product of products) {
    const specs = Array.isArray(product.specifications) ? product.specifications : [];
    const values = new Map(specs.filter(Boolean).map(({ label, value }) => [normalize(label), normalize(value)]));
    const sameSku = sku.length >= 5 && [values.get('sku'), values.get('productsku')].includes(sku);
    const sameModel = model.length >= 4 && [values.get('model'), values.get('modelnumber'), values.get('modelno')].includes(model);
    const sameBrand = Boolean(brand && brand === normalize(product.brand));
    const sameName = name && name === normalize(product.name);
    const similarName = stem.length === 28 && normalize(product.name).startsWith(stem);
    const sameImage = product.images?.some((url) => images.has(imageUrl(url)));
    const conflict = source.specs.some(({ label, value }) => {
      const key = normalize(label);
      return variantLabels.test(key) && values.has(key) && values.get(key) !== normalize(value);
    });
    if (sameSku && sameBrand && (sameModel || sameName) && !conflict) strong.push(product);
    if (sameName || similarName || sameSku || (sameModel && sameBrand) || sameImage) candidates.push(product.id);
  }
  if (strong.length === 1 && candidates.length === 1) return { match: strong[0] };
  return { candidates: candidates.slice(0, 10) };
}
