import dotenv from 'dotenv';
import { sql } from 'drizzle-orm';
import { setTimeout as wait } from 'node:timers/promises';
import { estimateBytes, SOURCE, storageAllows, syncConfig, SyncError } from '../src/lib/product-sync/config.js';
import { parseProduct, supplierReader } from '../src/lib/product-sync/supplier.js';

dotenv.config({ path: '.env.local', quiet: true });
const { db } = await import('../src/lib/db/index.js');
const { measureStorage } = await import('../src/lib/product-sync/storage.js');
const config = syncConfig();
const apply = process.argv.includes('--apply');
const limitArg = process.argv.find((arg) => arg.startsWith('--limit='));
const limit = limitArg ? Number(limitArg.slice('--limit='.length)) : Infinity;
const emptyGallery = sql`coalesce(cardinality(p.images), 0) = 0`;
const progress = { checked: 0, repaired: 0, noImage: 0, failed: 0 };
let read = supplierReader(config.delay);

async function recover(row) {
  try {
    const product = parseProduct(await read(row.url), row.url);
    if (product.canonical !== row.url || (row.source_key.startsWith('wc:') && product.key !== row.source_key)) {
      throw new SyncError('Supplier product identity changed.');
    }
    if (!product.images.length) progress.noImage++;
    return { id: row.id, images: product.images };
  } catch (error) {
    if (!(error instanceof SyncError) || error.retryAfter || error.message === 'Supplier returned HTTP 403.') throw error;
    progress.failed++;
    console.warn(JSON.stringify({ id: row.id, reason: error.message }));
    return null;
  }
}

async function recoverGroup(group) {
  const recovered = [];
  for (let attempt = 0; group.length; attempt++) {
    const results = await Promise.allSettled(group.map(recover));
    const errors = results.filter((result) => result.status === 'rejected');
    const unexpected = errors.find(({ reason }) => !(reason instanceof SyncError) || !reason.retryAfter);
    if (unexpected) throw unexpected.reason;
    recovered.push(...results.flatMap((result) =>
      result.status === 'fulfilled' && result.value?.images.length ? [result.value] : []));
    if (!errors.length) break;
    if (attempt === 2) throw errors[0].reason;
    group = errors.map((result) => group[results.indexOf(result)]);
    await wait(Math.max(...errors.map(({ reason }) => reason.retryAfter)) * 1000);
    read = supplierReader(config.delay);
  }
  return recovered;
}

try {
  if (limitArg && (!Number.isSafeInteger(limit) || limit < 1)) throw new Error('Use a positive integer for --limit.');
  const { rows: [initial] } = await db.execute(sql`
    SELECT count(*)::int AS empty FROM product_sync_sources s JOIN products p ON p.id = s.product_id
    WHERE s.source = ${SOURCE} AND s.origin = 'imported' AND ${emptyGallery}
  `);
  console.log(JSON.stringify({ apply, ...initial }));
  if (apply) {
    let after = '00000000-0000-0000-0000-000000000000';
    while (progress.checked < limit) {
      const { rows } = await db.execute(sql`
        SELECT p.id, s.url, s.source_key FROM product_sync_sources s JOIN products p ON p.id = s.product_id
        WHERE s.source = ${SOURCE} AND s.origin = 'imported' AND ${emptyGallery}
          AND p.id > ${after}::uuid
        ORDER BY p.id LIMIT ${Math.min(24, limit - progress.checked)}
      `);
      if (!rows.length) break;
      const updates = [];
      for (let offset = 0; offset < rows.length; offset += config.productConcurrency) {
        updates.push(...await recoverGroup(rows.slice(offset, offset + config.productConcurrency)));
      }
      if (updates.length) {
        if (!storageAllows(await measureStorage(config), estimateBytes(updates))) {
          throw new SyncError('Storage safety limit reached. Existing repairs are saved.');
        }
        const result = await db.execute(sql`
          UPDATE products p SET images = repair.images
          FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb) AS repair(id uuid, images text[])
          WHERE p.id = repair.id AND ${emptyGallery} AND EXISTS (
            SELECT 1 FROM product_sync_sources s
            WHERE s.product_id = p.id AND s.source = ${SOURCE} AND s.origin = 'imported'
          )
        `);
        progress.repaired += result.rowCount;
      }
      progress.checked += rows.length;
      after = rows.at(-1).id;
      console.log(JSON.stringify(progress));
    }
    const { rows: [result] } = await db.execute(sql`
      SELECT count(*)::int AS remaining FROM product_sync_sources s JOIN products p ON p.id = s.product_id
      WHERE s.source = ${SOURCE} AND s.origin = 'imported' AND ${emptyGallery}
    `);
    console.log(JSON.stringify({ finished: true, ...progress, ...result }));
  }
} catch (error) {
  console.error('Supplier image repair stopped:', error instanceof SyncError ? error.message : error.cause?.code || error.code || error.name);
  process.exitCode = 1;
} finally {
  await globalThis.pgPool?.end();
}
