import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { SyncError } from './config.js';
import { normalize } from './matching.js';

function slugFor(name) {
  return name.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-').slice(0, 255).replace(/^-|-$/g, '');
}

function termKey(value) {
  return normalize(value) || (typeof value === 'string' ? value.normalize('NFKC').trim().toLowerCase() : '');
}

const categoryGroups = [
  ['Sunglasses', 'sunglasses', 'sunglass', 'men-s-sunglasses', 'women-s-sunglasses', 'mens-sunglasses', 'womens-sunglasses', 'ladies-sunglasses', 'premium-sunglasses'],
  ['Belts', 'belts', 'belt', 'mens-belts', 'ladies-belts', 'womens-belts'],
  ["Women's Bags Collection", 'bags', 'bag', 'handbags', 'handbag', 'women-s-bags-collection', 'ladies-bags', 'womens-bags', 'women-s-bags', 'ladies-handbags'],
  ['Couple Watch', 'couple-watch', 'couple-watches'],
  ['Ladies Watch', 'ladies-watch', 'ladies-watches', 'women-s-watch', 'women-s-watches', 'womens-watch', 'womens-watches', 'women-watch'],
  ["Men's Watch", 'men-s-watch', 'men-s-watches', 'mens-watch', 'mens-watch-2', 'mens-watches', 'men-watch'],
];
const nonCategories = new Set(['best-sellers', 'new-arrivals', 'featured', 'uncategorized']);
const brandGroups = [
  ['Dior', 'Christian Dior'],
  ['Emporio Armani', 'Armani Exchange & Emporio Armani'],
  ['Armani Exchange', 'Armani Exchange & Emporio Armani'],
  ['Patek Philippe', 'Patek Phillipe'],
];

export function catalogTaxonomy(product, supplierBrands, localBrands) {
  const terms = product.categoryTerms.filter(({ slug }) => !nonCategories.has(slug));
  const slugs = new Set([...terms.map(({ slug }) => slug), ...product.categorySlugs].map(termKey));
  const group = categoryGroups.find(([, ...aliases]) => aliases.some((alias) => slugs.has(termKey(alias))));
  const categoryTerms = group ? [{ name: group[0], slug: group[1], aliases: group.slice(1) }] : terms;
  const published = new Map(supplierBrands);
  const local = new Map(localBrands.map(({ slug, name }) => [termKey(slug), name]));
  const tagged = [...new Set(product.tags.map((tag) => published.get(tag) || local.get(termKey(tag))).filter(Boolean))];
  const brand = product.brand || (tagged.length === 1 ? tagged[0] : null);
  return { ...product, brand, categoryTerms, categories: categoryTerms.map(({ name }) => name) };
}

function findMatch(term, records, type) {
  const keys = new Set([termKey(term.name), termKey(term.slug)].filter(Boolean));
  const exact = records.filter(({ name, slug }) => keys.has(termKey(name)) || keys.has(termKey(slug)));
  const aliases = new Set((term.aliases || []).map(termKey));
  const matches = exact.length ? exact : records.filter(({ name, slug }) => aliases.has(termKey(name)) || aliases.has(termKey(slug)));
  if (matches.length > 1) {
    throw new SyncError(`Multiple HodaHub ${type} records match “${term.name}”. Resolve the matching records in admin, then retry.`);
  }
  return matches[0];
}

export function planProductTaxonomy(product, catalog, fallback, batch, existingCategoryId) {
  const categories = [...catalog.categories, ...batch.flatMap((item) => item.taxonomy?.categories || [])];
  const brands = [...catalog.brands, ...batch.flatMap((item) => item.taxonomy?.brands || [])];
  const plan = { categories: [], brands: [] };
  const seen = new Set();
  let category;
  // The deepest breadcrumb is the assigned category. Build its missing ancestors
  // only until the path reaches a local category.
  for (const term of [...product.categoryTerms].reverse()) {
    const nameKey = termKey(term.name);
    const slug = slugFor(term.slug);
    const slugKey = termKey(slug);
    if (seen.has(nameKey) || seen.has(slugKey)) continue;
    if (nameKey) seen.add(nameKey);
    seen.add(slugKey);
    const existing = findMatch(term, categories, 'category');
    const next = existing || { id: randomUUID(), name: term.name, slug, parentId: null };
    if (!existing && !slug) throw new SyncError(`Supplier category “${term.name}” needs a valid slug before import.`);
    category ||= next;
    if (plan.categories.length) plan.categories.at(-1).parentId = next.id;
    if (existing) break;
    plan.categories.push(next);
  }
  category ||= categories.find(({ id }) => id === existingCategoryId) || categories.find(({ slug }) => slug === fallback);
  if (!category) throw new SyncError('Supplier category is missing. Configure an existing fallback category slug, then retry.');

  let brand;
  if (product.brand) {
    const aliases = brandGroups.filter(([name]) => termKey(name) === termKey(product.brand)).flat();
    const term = { name: product.brand, slug: slugFor(product.brand), aliases };
    brand = findMatch(term, brands, 'brand');
    if (!brand) {
      if (!term.slug) throw new SyncError(`Supplier brand “${term.name}” needs a valid slug before import.`);
      brand = { ...term, id: randomUUID() };
      plan.brands.push(brand);
    }
  }
  return { ...plan, categoryId: category.id, brandId: brand?.id || null };
}

export async function writeProductTaxonomy(tx, prepared) {
  const categoryPlans = prepared.flatMap((item) => item.taxonomy?.categories || []);
  const brandPlans = prepared.flatMap((item) => item.taxonomy?.brands || []);
  const actualIds = new Map();
  const insertedCategoryIds = new Set();
  const counts = { newCategories: 0, newBrands: 0 };
  for (const [table, plans, counter] of [
    ['categories', categoryPlans, 'newCategories'],
    ['brands', brandPlans, 'newBrands'],
  ]) {
    if (!plans.length) continue;
    const relation = sql.identifier(table);
    const records = JSON.stringify(plans);
    const { rows: inserted } = await tx.execute(sql`
      INSERT INTO ${relation} (id, name, slug)
      SELECT id, name, slug FROM jsonb_to_recordset(${records}::jsonb) AS term(id uuid, name text, slug text)
      ON CONFLICT (slug) DO NOTHING RETURNING id
    `);
    counts[counter] = inserted.length;
    if (table === 'categories') {
      for (const { id } of inserted) insertedCategoryIds.add(id);
    }
    // Read the winner of a concurrent insert by slug and keep local edits intact.
    const { rows: saved } = await tx.execute(sql`
      SELECT term.id AS proposed_id, term.name AS proposed_name, local.id, local.name
      FROM jsonb_to_recordset(${records}::jsonb) AS term(id uuid, name text, slug text)
      JOIN ${relation} local ON local.slug = term.slug
    `);
    if (saved.length !== plans.length || saved.some((row) => termKey(row.name) !== termKey(row.proposed_name))) {
      throw new SyncError(`A matching ${table === 'categories' ? 'category' : 'brand'} slug changed during import. Resume to review the current matches.`, 409);
    }
    for (const row of saved) actualIds.set(row.proposed_id, row.id);
  }
  const parents = categoryPlans.filter(({ id, parentId }) => parentId && insertedCategoryIds.has(id)).map(({ id, parentId }) => ({
    id, parentId: actualIds.get(parentId) || parentId,
  }));
  if (parents.length) await tx.execute(sql`
    INSERT INTO category_relations (category_id, parent_id)
    SELECT id, "parentId" FROM jsonb_to_recordset(${JSON.stringify(parents)}::jsonb) AS term(id uuid, "parentId" uuid)
    WHERE id <> "parentId" ON CONFLICT (category_id, parent_id) DO NOTHING
  `);
  return { actualIds, counts };
}
