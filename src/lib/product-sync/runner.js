import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { parseCatalogPage, resolveTaggedBrand } from './catalog.js';
import { ACTIVE, SOURCE, SyncError, estimateBytes, storageAllows, storageStopMessage, syncConfig } from './config.js';
import { resolveImages } from './images.js';
import { ensureSchema, pruneHistory, rows } from './jobs.js';
import { fingerprint, matchManualProduct, normalize, sourceSnapshot } from './matching.js';
import { measureStorage } from './storage.js';
import { CATALOG_ARCHIVES, parseProduct, parseSitemap, productUrl, SITEMAP, supplierReader } from './supplier.js';
import { catalogTaxonomy, planProductTaxonomy, writeProductTaxonomy } from './taxonomy.js';

const LEASE_SECONDS = 70;
const SLICE_MS = 43_000;
const DEFAULT_STOCK = 10;
const staging = (value) => JSON.stringify(value);

function addCounts(current, added) {
  const counters = { ...current };
  for (const [key, value] of Object.entries(added)) counters[key] = (counters[key] || 0) + value;
  return counters;
}

async function claim(localWorker) {
  const [job] = await rows(db, sql`
    UPDATE product_sync_jobs SET lease = ${randomUUID()}, lease_until = now() + make_interval(secs => ${LEASE_SECONDS}),
      status = 'running', started_at = coalesce(started_at, now())
    WHERE status IN ('pending','running') AND (lease_until IS NULL OR lease_until <= now())
      AND CASE WHEN cursor->>'localOnly' = 'true' THEN ${localWorker}
        AND coalesce((cursor->>'localRunAfter')::timestamptz, '-infinity'::timestamptz) <= now()
      ELSE run_after <= now() END
    RETURNING *
  `);
  return job;
}

async function lockJob(tx, job) {
  const [current] = await rows(tx, sql`
    SELECT * FROM product_sync_jobs WHERE id = ${job.id} AND lease = ${job.lease}
    AND status = 'running' AND lease_until > now() FOR UPDATE
  `);
  return current;
}

async function patchJob(tx, job, { phase = job.phase, counters = job.counters, cursor = job.cursor, storage = job.storage_after } = {}) {
  const [saved] = await rows(tx, sql`
    UPDATE product_sync_jobs SET phase = ${phase}, counters = ${staging(counters)}::jsonb,
      cursor = ${staging(cursor)}::jsonb, storage_after = ${storage}
    WHERE id = ${job.id} AND lease = ${job.lease} AND lease_until > now()
    RETURNING *
  `);
  return saved;
}

async function finish(tx, job, status, reason = null, storage = job.storage_after) {
  await tx.execute(sql`
    UPDATE product_sync_jobs SET status = ${status}, reason = ${reason}, phase = 'finished',
      lease = NULL, lease_until = NULL, finished_at = now(), storage_after = ${storage}
    WHERE id = ${job.id} AND lease = ${job.lease}
  `);
}

async function boundedWrite(job, config, estimate, work) {
  return db.transaction(async (tx) => {
    const latest = await lockJob(tx, job);
    if (!latest) return null;
    if (latest.stop_requested) {
      await finish(tx, latest, 'cancelled', 'Stopped by an administrator.');
      return null;
    }
    const before = await measureStorage(config, tx);
    if (!storageAllows(before, estimate)) {
      await finish(tx, latest, 'storage_limit', storageStopMessage(config), before.bytes);
      return null;
    }
    const result = await work(tx, latest);
    const after = await measureStorage(config, tx);
    const saved = await patchJob(tx, latest, { ...result, storage: after.bytes });
    if (!saved) throw new SyncError('Worker lease expired before checkpoint.', 503, 1);
    if (!storageAllows(after)) {
      await finish(tx, saved, 'storage_limit', storageStopMessage(config), after.bytes);
      return null;
    }
    return saved;
  });
}

async function discover(job, config, read) {
  const cursor = job.cursor;
  if (!cursor.shards) {
    await patchJob(db, job, { phase: 'discovering' });
    const shards = parseSitemap(await read(SITEMAP, 'xml'), true);
    return boundedWrite(job, config, estimateBytes([shards]), async () => ({
      phase: 'scanning', cursor: { ...cursor, shards, shard: 0, offset: 0 },
    }));
  }
  await patchJob(db, job, { phase: 'scanning' });
  const shard = parseSitemap(await read(cursor.shards[cursor.shard], 'xml'), false);
  const remaining = job.dry_run ? job.sample_size - (job.counters.discovered || 0) : 2000;
  const urls = shard.slice(cursor.offset, cursor.offset + remaining);
  const offset = cursor.offset + urls.length;
  const nextShard = offset >= shard.length ? cursor.shard + 1 : cursor.shard;
  return boundedWrite(job, config, estimateBytes(urls), async (tx, latest) => {
    const added = await rows(tx, sql`
      INSERT INTO product_sync_entries (job_id, url)
      SELECT ${job.id}, value FROM jsonb_array_elements_text(${staging(urls)}::jsonb)
      ON CONFLICT (job_id, url) DO NOTHING RETURNING id
    `);
    const counters = addCounts(latest.counters, { discovered: added.length });
    const done = nextShard >= cursor.shards.length || job.dry_run && counters.discovered >= job.sample_size;
    return { counters, cursor: done
      ? { done: true, preview: cursor.preview, useSupplierImages: cursor.useSupplierImages }
      : { ...cursor, shard: nextShard, offset: nextShard === cursor.shard ? offset : 0 } };
  });
}

async function queueCatalogProducts(tx, jobId, urls) {
  return rows(tx, sql`
    INSERT INTO product_sync_entries (job_id, url)
    SELECT ${jobId}, value FROM jsonb_array_elements_text(${staging(urls)}::jsonb)
    ON CONFLICT (job_id, url) DO NOTHING RETURNING id
  `);
}

async function stageExistingImports(job, config) {
  const catalog = job.cursor.catalog || {};
  return boundedWrite(job, config, 512_000, async (tx, latest) => {
    const items = await rows(tx, sql`
      SELECT s.source_key, s.url, p.id FROM product_sync_sources s JOIN products p ON p.id = s.product_id
      WHERE s.source = ${SOURCE} AND s.origin = 'imported' AND s.source_key > ${catalog.after || ''}
        AND (NOT (s.snapshot ? 'catalogPublished') OR s.snapshot ? 'catalogCategoryPending' OR p.brand_id IS NULL)
      ORDER BY s.source_key LIMIT ${config.batch}
    `);
    const sourceKeys = staging(items.map(({ source_key }) => source_key));
    const published = items.length ? await rows(tx, sql`
      WITH unpublished AS (
        SELECT p.id, p.is_active FROM products p JOIN product_sync_sources s ON s.product_id = p.id
        WHERE (NOT p.is_active OR p.show_on_home) AND s.source = ${SOURCE} AND s.origin = 'imported'
          AND NOT (s.snapshot ? 'catalogPublished')
          AND s.source_key IN (SELECT value FROM jsonb_array_elements_text(${sourceKeys}::jsonb))
        FOR UPDATE OF p
      )
      UPDATE products p SET stock = CASE WHEN NOT u.is_active AND p.stock = 0 THEN ${DEFAULT_STOCK} ELSE p.stock END,
        is_out_of_stock = u.is_active AND p.is_out_of_stock, is_active = true, show_on_home = false
      FROM unpublished u WHERE p.id = u.id RETURNING p.id, NOT u.is_active AS activated
    `) : [];
    const activated = published.filter((item) => item.activated);
    if (items.length) await tx.execute(sql`
      UPDATE product_sync_sources s SET snapshot = s.snapshot || jsonb_build_object('catalogPublished', true)
        || CASE WHEN s.product_id::text IN (SELECT value FROM jsonb_array_elements_text(${staging(activated.map(({ id }) => id))}::jsonb))
          THEN '{"catalogCategoryPending":true}'::jsonb ELSE '{}'::jsonb END
      WHERE s.source = ${SOURCE} AND s.origin = 'imported' AND NOT (s.snapshot ? 'catalogPublished')
        AND s.source_key IN (SELECT value FROM jsonb_array_elements_text(${sourceKeys}::jsonb))
    `);
    const added = await queueCatalogProducts(tx, job.id, items.map(({ url }) => url));
    return {
      phase: 'publishing_drafts',
      counters: addCounts(latest.counters, { discovered: added.length, activated: activated.length }),
      cursor: { ...latest.cursor, catalog: { ...catalog, seeded: items.length < config.batch, after: items.at(-1)?.source_key || catalog.after } },
    };
  });
}

async function readCatalogPage(read, url) {
  try {
    return parseCatalogPage(await read(url, 'catalog'), url);
  } catch (error) {
    if (!(error instanceof SyncError) || error.retryAfter) throw error;
    throw new SyncError(`${error.message} Catalog page: ${url}`, error.status);
  }
}

async function discoverCatalog(job, config, read, deadline) {
  const catalog = job.cursor.catalog;
  await patchJob(db, job, { phase: 'scanning_catalog' });
  if (!catalog.brands) {
    const shop = await readCatalogPage(read, CATALOG_ARCHIVES.at(-1));
    return boundedWrite(job, config, estimateBytes(shop.brands), async (tx, latest) => ({
      cursor: { ...latest.cursor, catalog: { ...catalog, brands: shop.brands } },
    }));
  }
  const brands = new Map(catalog.brands);
  const urls = new Set();
  let archive = catalog.archive || 0;
  let address = catalog.address || CATALOG_ARCHIVES[archive];
  let pages = 0;
  let failure;
  while (address && pages < 6 && Date.now() + 6500 < deadline) {
    try {
      const page = await readCatalogPage(read, address);
      for (const url of page.urls) urls.add(url);
      for (const [slug, brand] of page.brands) brands.set(slug, brand);
      pages += 1;
      address = page.next || CATALOG_ARCHIVES[++archive];
    } catch (error) {
      failure = error;
      break;
    }
  }
  if (!pages) {
    if (failure) throw failure;
    throw new SyncError('Worker time slice ended.', 503, 1);
  }
  const next = { ...catalog, archive, address, brands: [...brands] };
  const saved = await boundedWrite(job, config, estimateBytes([...urls, next.brands]), async (tx, latest) => {
    const added = await queueCatalogProducts(tx, job.id, [...urls]);
    return {
      phase: 'scanning_catalog', counters: addCounts(latest.counters, { discovered: added.length, catalogPages: pages }),
      cursor: { ...latest.cursor, catalog: next, done: !address },
    };
  });
  if (failure && saved) throw failure;
  return saved;
}

async function existingSource(product) {
  return rows(db, sql`
    SELECT s.*, p.brand_id, p.category_id FROM product_sync_sources s LEFT JOIN products p ON p.id = s.product_id
    WHERE source = ${SOURCE} AND (source_key = ${product.key} OR url = ${product.canonical})
    LIMIT 2
  `);
}

async function manualCandidates(product) {
  const name = normalize(product.name);
  const stem = name.slice(0, 28);
  const tokens = [product.sku, product.model].map(normalize).filter((value) => value.length >= 4);
  const slug = new URL(product.canonical).pathname.split('/')[2];
  return rows(db, sql`
    SELECT p.id, p.name, coalesce(b.name, p.brand) AS brand, p.images, p.specifications, p.product_link AS "productLink"
    FROM products p LEFT JOIN brands b ON b.id = p.brand_id
    WHERE position(${`/product/${slug}`} in lower(p.product_link)) > 0
      OR regexp_replace(lower(p.name), '[^a-z0-9]', '', 'g') LIKE ${`${stem}%`}
      OR cardinality(ARRAY(SELECT x FROM unnest(p.images) x WHERE split_part(x, '?', 1) IN (
        SELECT value FROM jsonb_array_elements_text(${staging(product.images)}::jsonb)
      ))) > 0
      OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(${staging(tokens)}::jsonb) v
        WHERE regexp_replace(lower(p.specifications::text), '[^a-z0-9]', '', 'g') LIKE '%' || v.value || '%')
    ORDER BY (position(${`/product/${slug}`} in lower(p.product_link)) > 0) DESC NULLS LAST, p.id LIMIT 101
  `);
}

function failure(entry, reason, retryable = true) {
  return { entry, outcome: 'failed', reason, retryable };
}

function planBoxLinks(product, productId, addons, prepared) {
  const planned = newBoxes(prepared.flatMap((item) => item.addonLinks || []));
  const available = [...addons, ...planned.map(({ addonId, newName }) => ({ id: addonId, name: newName, active: true }))];
  const links = new Map();
  for (const option of product.options) {
    if (option.included || !/\bbox(?:es)?\b/i.test(option.label)) continue;
    const hex = option.id ? fingerprint(`${SOURCE}:box:${option.id}`).slice(0, 32) : null;
    const sourceId = hex && `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
    const exact = sourceId && available.find(({ id }) => id === sourceId);
    const matches = exact ? [exact] : available.filter(({ name }) => normalize(name) === normalize(option.label));
    if (matches.length > 1 || matches.some(({ active }) => !active)) {
      throw new SyncError(`Box “${option.label}” matches multiple add-ons or an inactive add-on. Review the add-on in admin, then retry.`);
    }
    const addonId = matches[0]?.id || sourceId;
    if (!addonId) continue;
    const previous = links.get(addonId);
    if (previous && previous.price !== option.price) {
      throw new SyncError(`Multiple supplier prices match box “${option.label}”. Review the supplier options before retrying.`);
    }
    if (!matches.length) available.push({ id: addonId, name: option.label, active: true });
    links.set(addonId, previous || { productId, addonId, price: option.price, newName: matches.length ? null : option.label });
  }
  return [...links.values()];
}

async function preloadProduct(entry, read, job, catalog) {
  try {
    const parsed = parseProduct(await read(entry.url), entry.url);
    const product = job.cursor.fullCatalog ? catalogTaxonomy(parsed, job.cursor.catalog?.brands || [], catalog.brands) : parsed;
    if (job.cursor.fullCatalog && !product.brand) {
      product.brand = await resolveTaggedBrand(product, read, catalog.cachedBrands, catalog.verifiedBrands);
    }
    const sourceRows = await existingSource(product);
    const candidates = sourceRows.length ? [] : await manualCandidates(product);
    return { product, sourceRows, candidates };
  } catch (error) {
    return { error };
  }
}

async function prepare(entry, job, config, preloaded, catalog, prepared) {
  const { product, sourceRows, candidates } = preloaded;
  const snapshot = sourceSnapshot(product, job.include_boxes, config.direct);
  const hash = fingerprint(snapshot);
  const earlier = prepared.find((item) => item.product?.key === product.key || item.product?.canonical === product.canonical);
  if (earlier) return { entry, outcome: 'skipped', reason: 'Supplier item already appeared in this batch.' };
  const base = { entry, product, snapshot, hash };
  if (sourceRows.length > 1 || sourceRows.some((row) => row.source_key.startsWith('wc:') &&
    product.id && row.source_key !== product.key)) {
    return failure(entry, 'Supplier ID and canonical URL disagree with an existing link.', false);
  }
  const source = sourceRows[0];
  if (source) {
    if (!source.product_id) return { ...base, outcome: 'skipped', reason: 'Supplier item was excluded or its local product was deleted.' };
    const key = product.id ? product.key : source.source_key;
    const imported = job.cursor.fullCatalog && source.origin === 'imported';
    const relinkCategory = imported && source.snapshot.catalogCategoryPending && product.categoryTerms.length > 0;
    const missingBrand = imported && !source.brand_id && product.brand;
    const taxonomy = relinkCategory || missingBrand ? planProductTaxonomy({
      ...product, categoryTerms: relinkCategory ? product.categoryTerms : [], brand: missingBrand ? product.brand : null,
    }, catalog, config.fallbackCategory, prepared, source.category_id) : null;
    const repair = taxonomy ? {
      id: source.product_id, previousCategoryId: source.category_id,
      categoryId: relinkCategory ? taxonomy.categoryId : null, brandId: taxonomy.brandId,
      brand: missingBrand || null,
    } : null;
    if (source.fingerprint === hash && source.url === product.canonical && source.source_key === key && !repair) {
      return { ...base, outcome: 'skipped' };
    }
    const published = source.snapshot.catalogPublished;
    const pendingCategory = source.snapshot.catalogCategoryPending && !relinkCategory;
    return { ...base, outcome: 'updated', source, key, taxonomy, repair, snapshot: {
      ...snapshot, ...(published ? { catalogPublished: true } : {}),
      ...(pendingCategory ? { catalogCategoryPending: true } : {}),
    } };
  }
  const inBatch = prepared.filter(({ draft }) => draft).map(({ draft }) => ({
    id: draft.id, name: draft.name, brand: draft.brand, images: draft.images, specifications: draft.specs, productLink: draft.link,
  }));
  const match = matchManualProduct(product, [...candidates, ...inBatch]);
  if (candidates.length > 100) return failure(entry, 'Too many potential matches. Narrow the supplier product identity before retrying.', false);
  if (match.match && !prepared.some((item) => item.linkId === match.match.id)) {
    const [linked] = await rows(db, sql`
      SELECT source_key FROM product_sync_sources WHERE source = ${SOURCE} AND product_id = ${match.match.id}
    `);
    if (!linked) return { ...base, outcome: 'matched', linkId: match.match.id };
  }
  const possible = match.candidates?.length ? match.candidates : match.match ? [match.match.id] : [];
  if (possible.length) return { ...base, outcome: 'duplicate', candidates: possible, reason: 'Existing products require review.' };
  if (!product.selling) return failure(entry, 'No unambiguous INR selling price was found.', false);
  const storeDirectImages = !job.dry_run && config.direct;
  if (!storeDirectImages && !product.images.length) return failure(entry, 'No supported supplier image URL was found.');
  if (!config.direct && !config.copy && !job.dry_run) return failure(entry, 'Supplier image delivery is disabled.');
  const taxonomy = planProductTaxonomy(product, catalog, config.fallbackCategory, prepared);
  const directImages = storeDirectImages ? product.images : [];
  const draft = {
    id: randomUUID(), name: product.name,
    slug: `${product.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 160) || 'watch'}-${fingerprint(product.key).slice(0, 16)}`,
    description: product.description || null, link: product.canonical, categoryId: taxonomy.categoryId,
    brandId: taxonomy.brandId,
    brand: product.brand, price: Number(product.regular) > Number(product.selling) ? product.regular : product.selling,
    discount: Number(product.regular) > Number(product.selling) ? product.selling : null,
    specs: [...product.specs, ...[
      { label: 'SKU', value: product.sku }, { label: 'Model number', value: product.model },
    ].filter(({ value }) => value)].slice(0, 26),
    images: directImages, active: Boolean(job.cursor.fullCatalog),
  };
  const addonLinks = job.include_boxes ? planBoxLinks(product, draft.id, catalog.addons, prepared) : [];
  return { ...base, outcome: job.dry_run ? 'planned' : 'imported', draft, taxonomy, addonLinks,
    snapshot: draft.active ? { ...snapshot, catalogPublished: true } : snapshot,
    ...(directImages.length ? { imageCounts: { externalImages: directImages.length } } : {}) };
}

async function prepareImages(result, job, config, read, deadline, prepared) {
  if (!result.draft) return result;
  // A catalog-only sample can verify images without adopting their URLs or uploading.
  const imageConfig = job.dry_run && !config.direct && !config.copy ? { ...config, direct: true } : config;
  const image = await resolveImages({
    urls: result.product.images, read, config: imageConfig, dryRun: job.dry_run, deadline,
    lookupHash: async (hash) => {
      for (const item of prepared) if (item.assets?.has(hash)) return item.assets.get(hash);
      const [existing] = await rows(db, sql`SELECT url FROM product_sync_images WHERE hash = ${hash}`);
      return existing?.url;
    },
  });
  if (!image.images.length && !(job.dry_run && image.counts.plannedUploads)) {
    return failure(result.entry, 'No supplier image could be validated under the configured delivery policy.');
  }
  result.draft.images = image.images;
  result.assets = image.assets;
  result.imageCounts = image.counts;
  return result;
}

function newBoxes(links) {
  return [...new Map(links.filter(({ newName }) => newName).map((link) => [link.addonId, link])).values()];
}

async function writeProducts(tx, prepared) {
  const { actualIds, counts } = await writeProductTaxonomy(tx, prepared);
  const drafts = prepared.flatMap(({ draft }) => draft ? [{
    ...draft, categoryId: actualIds.get(draft.categoryId) || draft.categoryId,
    brandId: actualIds.get(draft.brandId) || draft.brandId,
  }] : []);
  if (drafts.length) await tx.execute(sql`
    INSERT INTO products (id, name, slug, description, price, discount_price, category_id, brand, brand_id,
      stock, is_out_of_stock, images, is_active, show_on_home, is_best_seller, cod_available, specifications, product_link)
    SELECT id, name, slug, description, price, discount, "categoryId", brand, "brandId",
      CASE WHEN active THEN ${DEFAULT_STOCK} ELSE 0 END, NOT active, images, active, false, false, active, specs, link
    FROM jsonb_to_recordset(${staging(drafts)}::jsonb) AS x(id uuid, name text, slug text, description text,
      price numeric, discount numeric, "categoryId" uuid, brand text, "brandId" uuid, images text[], specs jsonb, link text, active boolean)
  `);
  const repairs = prepared.flatMap(({ repair }) => repair ? [{
    ...repair, categoryId: actualIds.get(repair.categoryId) || repair.categoryId,
    brandId: actualIds.get(repair.brandId) || repair.brandId,
  }] : []);
  const repaired = repairs.length ? await rows(tx, sql`
    WITH planned AS (
      SELECT x.*, p.brand_id IS NULL AND x."brandId" IS NOT NULL AS fill_brand,
        p.category_id = x."previousCategoryId" AND x."categoryId" IS NOT NULL AND p.category_id <> x."categoryId" AS move_category
      FROM jsonb_to_recordset(${staging(repairs)}::jsonb) AS x(id uuid, "previousCategoryId" uuid,
        "categoryId" uuid, "brandId" uuid, brand text)
      JOIN products p ON p.id = x.id FOR UPDATE OF p
    )
    UPDATE products p SET brand_id = CASE WHEN x.fill_brand THEN x."brandId" ELSE p.brand_id END,
      brand = CASE WHEN x.fill_brand THEN x.brand ELSE p.brand END,
      category_id = CASE WHEN x.move_category THEN x."categoryId" ELSE p.category_id END
    FROM planned x WHERE p.id = x.id AND (x.fill_brand OR x.move_category)
    RETURNING x.fill_brand, x.move_category
  `) : [];
  const links = prepared.flatMap(({ addonLinks }) => addonLinks || []);
  const newAddons = newBoxes(links);
  const insertedAddons = newAddons.length ? await rows(tx, sql`
      INSERT INTO addons (id, name, price, is_free)
      SELECT "addonId", "newName", price, price = 0
      FROM jsonb_to_recordset(${staging(newAddons)}::jsonb) AS x("addonId" uuid, "newName" text, price numeric)
      ON CONFLICT (id) DO NOTHING RETURNING id
    `) : [];
  if (links.length) await tx.execute(sql`
    INSERT INTO product_addons (product_id, addon_id, price_override, is_free_override)
    SELECT "productId", "addonId", price, price = 0
    FROM jsonb_to_recordset(${staging(links)}::jsonb) AS x("productId" uuid, "addonId" uuid, price numeric)
    ON CONFLICT (product_id, addon_id) DO NOTHING
  `);
  const newSources = prepared.flatMap((item) => item.draft || item.linkId ? [{
    key: item.product.key, url: item.product.canonical, product: item.draft?.id || item.linkId,
    origin: item.draft ? 'imported' : 'manual', hash: item.hash, snapshot: item.snapshot,
  }] : []);
  if (newSources.length) await tx.execute(sql`
    INSERT INTO product_sync_sources (source, source_key, url, product_id, origin, fingerprint, snapshot)
    SELECT ${SOURCE}, key, url, product, origin, hash, snapshot
    FROM jsonb_to_recordset(${staging(newSources)}::jsonb) AS x(key text, url text, product uuid, origin text, hash text, snapshot jsonb)
  `);
  const updates = prepared.flatMap((item) => item.source ? [{
    from: item.source.source_key, key: item.key, url: item.product.canonical, hash: item.hash, snapshot: item.snapshot,
  }] : []);
  if (updates.length) await tx.execute(sql`
    UPDATE product_sync_sources SET source_key = x.key, url = x.url, fingerprint = x.hash, snapshot = x.snapshot, updated_at = now()
    FROM jsonb_to_recordset(${staging(updates)}::jsonb) AS x("from" text, key text, url text, hash text, snapshot jsonb)
    WHERE source = ${SOURCE} AND source_key = x."from"
  `);
  const assets = [...new Map(prepared.flatMap(({ assets }) => [...(assets || [])]))].map(([hash, url]) => ({ hash, url }));
  if (assets.length) await tx.execute(sql`
    INSERT INTO product_sync_images (hash, url)
    SELECT hash, url FROM jsonb_to_recordset(${staging(assets)}::jsonb) AS x(hash text, url text)
    ON CONFLICT (hash) DO NOTHING
  `);
  return { ...counts, newBoxes: insertedAddons.length,
    brandsBackfilled: repaired.filter(({ fill_brand }) => fill_brand).length,
    categoriesCorrected: repaired.filter(({ move_category }) => move_category).length,
  };
}

async function saveBatch(job, config, prepared, verifiedBrands) {
  return boundedWrite(job, config, estimateBytes(prepared), async (tx, latest) => {
    const cursor = { ...latest.cursor };
    if (cursor.fullCatalog && verifiedBrands.length) cursor.catalog = {
      ...cursor.catalog, verifiedBrands: [...(cursor.catalog?.verifiedBrands || []), ...verifiedBrands],
    };
    let taxonomyCounts;
    if (job.dry_run) {
      const categories = prepared.flatMap((item) => item.taxonomy?.categories || []);
      const brands = prepared.flatMap((item) => item.taxonomy?.brands || []);
      const addons = newBoxes(prepared.flatMap((item) => item.addonLinks || [])).map(({ addonId, newName }) => ({
        id: addonId, name: newName, active: true,
      }));
      cursor.preview = {
        categories: [...(cursor.preview?.categories || []), ...categories],
        brands: [...(cursor.preview?.brands || []), ...brands],
        addons: [...(cursor.preview?.addons || []), ...addons],
      };
      taxonomyCounts = { newCategories: categories.length, newBrands: brands.length, newBoxes: addons.length };
    } else {
      taxonomyCounts = await writeProducts(tx, prepared);
    }
    let counters = addCounts(latest.counters, taxonomyCounts);
    const outcomes = prepared.map((item) => {
      counters = addCounts(counters, { processed: 1, [item.outcome]: 1, ...item.imageCounts,
        brandsUnresolved: job.cursor.fullCatalog && item.draft && !item.draft.brandId ? 1 : 0,
        unavailable: /^(OutOfStock|Discontinued)$/.test(item.product?.availability || '') ? 1 : 0,
        boxOptions: job.include_boxes ? item.product?.options.filter(({ label }) => /\bbox(?:es)?\b/i.test(label)).length || 0 : 0,
        linkedBoxes: item.addonLinks?.length || 0,
      });
      return {
        id: item.entry.id, outcome: item.outcome, reason: item.reason || null, candidates: item.candidates || null,
        sourceUrl: item.outcome === 'duplicate' ? item.product?.canonical : null,
        sourceKey: item.outcome === 'duplicate' ? item.product?.key : null, retryable: item.retryable || false,
      };
    });
    await tx.execute(sql`
      UPDATE product_sync_entries SET outcome = x.outcome, reason = x.reason, candidates = x.candidates,
        source_key = x."sourceKey", source_url = x."sourceUrl", retryable = x.retryable
      FROM jsonb_to_recordset(${staging(outcomes)}::jsonb) AS x(id bigint, outcome text, reason text, candidates uuid[],
        "sourceKey" text, "sourceUrl" text, retryable boolean)
      WHERE product_sync_entries.id = x.id AND job_id = ${job.id}
    `);
    return { counters, cursor, phase: 'checking_storage' };
  });
}

async function processEntries(job, config, entries, read, deadline) {
  const [categories, brands, addons] = await Promise.all([
    rows(db, sql`SELECT id, name, slug FROM categories`),
    rows(db, sql`SELECT id, name, slug FROM brands`),
    rows(db, sql`SELECT id, name, is_active AS active FROM addons`),
  ]);
  const preview = job.dry_run ? job.cursor.preview : null;
  const catalog = {
    categories: [...categories, ...(preview?.categories || []).filter((term) => !categories.some(({ slug }) => slug === term.slug))],
    brands: [...brands, ...(preview?.brands || []).filter((term) => !brands.some(({ slug }) => slug === term.slug))],
    addons: [...addons, ...(preview?.addons || []).filter((term) => !addons.some(({ id }) => id === term.id))],
    cachedBrands: new Map(job.cursor.catalog?.verifiedBrands || []), verifiedBrands: new Map(),
  };
  await patchJob(db, job, { phase: 'checking_products' });
  const storage = await measureStorage(config);
  if (!storageAllows(storage, 100_000)) return boundedWrite(job, config, 100_000, async () => ({}));
  const prepared = [];
  let pause = null;
  let imagePhase = false;
  const preloaded = new Map();
  const concurrency = job.cursor.fullCatalog && config.direct ? config.productConcurrency : 2;
  for (const [index, entry] of entries.entries()) {
    if (Date.now() + 3500 >= deadline) break;
    if (index % concurrency === 0) {
      const [state] = await rows(db, sql`SELECT stop_requested FROM product_sync_jobs WHERE id = ${job.id} AND lease = ${job.lease}`);
      if (!state || state.stop_requested) break;
    }
    const lookahead = Date.now() + 6500 < deadline ? concurrency : 1;
    for (const next of entries.slice(index, index + lookahead)) {
      if (!preloaded.has(next.id)) preloaded.set(next.id, preloadProduct(next, read, job, catalog));
    }
    try {
      const current = await preloaded.get(entry.id);
      preloaded.delete(entry.id);
      if (current.error) throw current.error;
      let item = await prepare(entry, job, config, current, catalog, prepared);
      if (item.draft && (job.dry_run || !config.direct)) {
        if (!imagePhase) {
          await patchJob(db, job, { phase: 'processing_images' });
          imagePhase = true;
        }
        item = await prepareImages(item, job, config, read, deadline, prepared);
      }
      prepared.push(item);
    } catch (error) {
      if (!(error instanceof SyncError)) {
        await Promise.all(preloaded.values());
        throw error;
      }
      if (error.retryAfter || error.message === 'Supplier returned HTTP 403.') {
        pause = error;
        break;
      }
      prepared.push(failure(entry, error.message));
    }
  }
  // Finish speculative reads before checkpointing so a supplier pause applies to the next slice.
  for (const { error } of await Promise.all(preloaded.values())) {
    if (error?.retryAfter > (pause?.retryAfter || (pause ? 1 : 0)) ||
      (!(pause?.retryAfter > 1) && error?.message === 'Supplier returned HTTP 403.')) {
      pause = error;
    }
  }
  if (prepared.length) {
    const verifiedBrands = (await Promise.allSettled([...catalog.verifiedBrands].map(async ([tag, name]) => [tag, await name])))
      .flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
    await patchJob(db, job, { phase: prepared.some(({ draft }) => draft) ? 'importing' : 'updating' });
    job = await saveBatch(job, config, prepared, verifiedBrands);
  }
  if (pause && job) throw pause;
  return job;
}

async function release(job, error) {
  await db.transaction(async (tx) => {
    const current = await lockJob(tx, job);
    if (!current) return;
    if (current.stop_requested) {
      await finish(tx, current, 'cancelled', 'Stopped by an administrator.');
    } else if (error && !error.retryAfter) {
      const reason = error instanceof SyncError ? error.message : 'Database or synchronization worker failed. Resume from the last saved checkpoint.';
      await finish(tx, current, error.status === 422 && !current.counters.discovered ? 'failed' : 'interrupted', reason);
    } else {
      const delay = error?.retryAfter > 1 ? error.retryAfter : 0;
      const next = sql`now() + make_interval(secs => ${delay})`;
      // Keep local jobs outside older hosted workers' run-after window during rollout.
      await tx.execute(sql`
        UPDATE product_sync_jobs SET lease = NULL, lease_until = NULL,
          phase = ${delay ? 'backoff' : 'queued'}, reason = ${delay ? error.message : null},
          cursor = ${current.cursor.localOnly ? sql`jsonb_set(cursor, '{localRunAfter}', to_jsonb(${next}))` : sql`cursor`},
          run_after = ${current.cursor.localOnly ? sql`run_after` : next} WHERE id = ${job.id}
      `);
    }
  });
}

export async function runProductSync(deps = {}) {
  const settings = deps.config || syncConfig();
  await ensureSchema();
  let job = await claim(deps.localWorker === true);
  if (!job) {
    await pruneHistory(settings);
    return { state: 'idle' };
  }
  const config = job.cursor.useSupplierImages === true ? { ...settings, direct: true } : settings;
  const deadline = Date.now() + (deps.sliceMs || SLICE_MS);
  const read = deps.read || supplierReader(config.delay, deadline);
  const claimed = job;
  try {
    if (!job.dry_run && !config.direct && !config.copy) throw new SyncError('Authorized image delivery was disabled during synchronization.', 503);
    const ready = await boundedWrite(job, config, 8192, async () => ({ phase: 'checking_storage' }));
    if (!ready) return { state: 'stopped' };
    job = ready;
    while (job && Date.now() + 3500 < deadline) {
      if (job.cursor.fullCatalog && !job.cursor.done && !job.cursor.catalog?.seeded) {
        job = await stageExistingImports(job, config);
        continue;
      }
      if (job.cursor.fullCatalog && !job.cursor.done && !job.cursor.catalog?.brands) {
        job = await discoverCatalog(job, config, read, deadline);
        continue;
      }
      const entries = await rows(db, sql`
        SELECT id, url FROM product_sync_entries WHERE job_id = ${job.id} AND outcome = 'pending'
        ORDER BY id LIMIT ${config.batch}
      `);
      if (entries.length) {
        job = await processEntries(job, config, entries, read, deadline);
      } else if (!job.cursor.done) {
        job = job.cursor.fullCatalog ? await discoverCatalog(job, config, read, deadline) : await discover(job, config, read);
      } else {
        await patchJob(db, job, { phase: 'finalizing' });
        await db.transaction(async (tx) => {
          const current = await lockJob(tx, job);
          if (!current) return;
          const storage = await measureStorage(config, tx);
          const state = current.stop_requested ? 'cancelled' : storageAllows(storage) ? current.counters.failed ? 'errors' : 'completed' : 'storage_limit';
          const reason = state === 'storage_limit' ? storageStopMessage(config) : state === 'cancelled' ? 'Stopped by an administrator.' : null;
          await finish(tx, current, state, reason, storage.bytes);
        });
        await pruneHistory(config);
        return { state: 'finished' };
      }
    }
    if (!job) return { state: 'stopped' };
    await release(job);
    return { state: 'checkpointed' };
  } catch (error) {
    await release(claimed, error);
    if (!(error instanceof SyncError)) console.error('Product synchronization worker failed', error.cause?.code || error.code || error.name);
    return { state: error.retryAfter === 1 ? 'checkpointed' : error.retryAfter ? 'backoff' : 'interrupted' };
  }
}
