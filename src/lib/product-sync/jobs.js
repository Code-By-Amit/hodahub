import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { ACTIVE, LOCAL_WORKER_RUN_AFTER, RESUMABLE, SOURCE, SyncError, estimateBytes, storageAllows, storageStopMessage, syncConfig } from './config.js';
import { measureStorage } from './storage.js';

const jobLock = 903472661;
const statusList = sql`('pending', 'running')`;
export const listPageSize = 15;

export async function rows(connection, query) {
  return (await connection.execute(query)).rows;
}

export async function ensureSchema() {
  const [row] = await rows(db, sql`
    SELECT to_regclass('product_sync_jobs') IS NOT NULL
      AND to_regclass('product_sync_entries') IS NOT NULL
      AND to_regclass('product_sync_sources') IS NOT NULL
      AND to_regclass('product_sync_images') IS NOT NULL AS ready
  `);
  if (!row.ready) throw new SyncError('Apply the product synchronization database migration first.', 503);
}

export async function startJob(user, action, input, config = syncConfig()) {
  await ensureSchema();
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${jobLock})`);
    const [active] = await rows(tx, sql`SELECT id FROM product_sync_jobs WHERE status IN ${statusList}`);
    if (active) throw new SyncError('A product synchronization is already active.', 409);
    const [previous] = input.jobId ? await rows(tx, sql`SELECT * FROM product_sync_jobs WHERE id = ${input.jobId}`) : [];
    if (action !== 'start' && !previous) throw new SyncError('Synchronization report not found.', 404);
    if (previous?.dry_run) throw new SyncError('Use Sync Products to start an import from the catalog.', 409);
    const dryRun = previous?.dry_run ?? input.dryRun;
    const useSupplierImages = !dryRun && (previous ? previous.cursor?.useSupplierImages : input.useSupplierImages) === true;
    if (!dryRun && !useSupplierImages && !config.direct && !config.copy) {
      throw new SyncError('Choose an image delivery mode before importing products.', 503);
    }
    const storage = await measureStorage(config, tx);
    if (action === 'resume') {
      if (!RESUMABLE.includes(previous.status)) throw new SyncError('This synchronization cannot be resumed.', 409);
      if (!storageAllows(storage, 8192)) throw new SyncError(storageStopMessage(config), 409);
      const [job] = await rows(tx, sql`
        UPDATE product_sync_jobs SET status = 'pending', phase = 'queued', finished_at = NULL,
        reason = NULL, stop_requested = false, lease = NULL, lease_until = NULL,
        cursor = cursor - 'localRunAfter',
        run_after = ${previous.cursor.localOnly ? sql`${LOCAL_WORKER_RUN_AFTER}::timestamptz` : sql`now()`},
        storage_after = ${storage.bytes} WHERE id = ${previous.id} RETURNING id, status
      `);
      return { ...job, localOnly: Boolean(previous.cursor.localOnly) };
    }
    let retry = [];
    if (action === 'retry') {
      if (ACTIVE.includes(previous.status)) throw new SyncError('Wait for the selected synchronization to finish.', 409);
      const batch = Math.min(config.batch, 100);
      retry = await rows(tx, sql`
        SELECT id, url FROM product_sync_entries WHERE job_id = ${previous.id}
        AND outcome = 'failed' AND retryable ORDER BY id LIMIT ${batch}
      `);
      if (!retry.length) throw new SyncError('This report has no eligible failed products.', 409);
    }
    if (!storageAllows(storage, estimateBytes(retry) + 8192)) throw new SyncError(storageStopMessage(config), 409);
    const cursor = {
      ...(retry.length ? { done: true } : {}),
      ...(useSupplierImages ? { useSupplierImages: true } : {}),
      ...((previous?.cursor?.fullCatalog || input.fullCatalog) ? { fullCatalog: true } : {}),
      ...((previous ? previous.cursor?.localOnly : input.localOnly) ? { localOnly: true } : {}),
      ...(retry.length && previous?.cursor?.catalog ? { catalog: previous.cursor.catalog } : {}),
    };
    const [job] = await rows(tx, sql`
      INSERT INTO product_sync_jobs
        (admin_id, admin_name, dry_run, sample_size, include_boxes, cursor, counters, storage_before, storage_after, run_after)
      VALUES (${user.id}, ${String(user.name || user.email || 'Admin').slice(0, 255)}, ${dryRun},
        ${previous?.sample_size ?? input.sampleSize ?? 8}, ${previous?.include_boxes ?? input.includeBoxes ?? true},
        ${JSON.stringify(cursor)}::jsonb, ${JSON.stringify({ discovered: retry.length })}::jsonb,
      ${storage.bytes}, ${storage.bytes}, ${cursor.localOnly ? sql`${LOCAL_WORKER_RUN_AFTER}::timestamptz` : sql`now()`})
      RETURNING id, status, cursor
    `);
    if (retry.length) {
      await tx.execute(sql`
        INSERT INTO product_sync_entries (job_id, url)
        SELECT ${job.id}, value FROM jsonb_array_elements_text(${JSON.stringify(retry.map(({ url }) => url))}::jsonb)
      `);
      await tx.execute(sql`
        UPDATE product_sync_entries SET retryable = false
        WHERE id IN (SELECT value::bigint FROM jsonb_array_elements_text(${JSON.stringify(retry.map(({ id }) => id))}::jsonb))
      `);
    }
    return { id: job.id, status: job.status, localOnly: Boolean(job.cursor.localOnly) };
  });
}

export async function stopJob(id) {
  const [job] = await rows(db, sql`
    UPDATE product_sync_jobs
    SET stop_requested = true,
        status = CASE WHEN lease_until > now() THEN status ELSE 'cancelled' END,
        phase = CASE WHEN lease_until > now() THEN phase ELSE 'finished' END,
        finished_at = CASE WHEN lease_until > now() THEN finished_at ELSE now() END,
        reason = CASE WHEN lease_until > now() THEN reason ELSE 'Stopped by an administrator.' END
    WHERE id = ${id} AND status IN ${statusList} RETURNING id, status
  `);
  if (!job) throw new SyncError('This synchronization is no longer active.', 409);
  return job;
}

export function presentJob(job) {
  if (!job) return null;
  const { id, admin_name, status, phase, dry_run, include_boxes, stop_requested, reason, counters, cursor,
    storage_before, storage_after, created_at, started_at, finished_at, run_after, lease_until } = job;
  return {
    id, admin: admin_name, status, phase, dryRun: dry_run, includeBoxes: include_boxes, stopRequested: stop_requested,
    reason, counts: counters, totalKnown: Boolean(cursor.done), createdAt: created_at, startedAt: started_at,
    fullCatalog: Boolean(cursor.fullCatalog), localOnly: Boolean(cursor.localOnly),
    finishedAt: finished_at, runAfter: cursor.localOnly ? cursor.localRunAfter || null : run_after, leaseUntil: lease_until,
    durationMs: started_at ? Math.max(0, new Date(finished_at || Date.now()) - new Date(started_at)) : 0,
    storageBefore: Number(storage_before), storageAfter: Number(storage_after),
    estimatedAdded: Math.max(0, Number(storage_after) - Number(storage_before)),
  };
}

export async function dashboard(page, config = syncConfig()) {
  const storage = await measureStorage(config).catch((error) => ({ error: error.message }));
  try {
    await ensureSchema();
  } catch (error) {
    if (!(error instanceof SyncError)) throw error;
    return { ready: false, authorized: true, storage, notice: error.message };
  }
  const [[active], [success], [total], history] = await Promise.all([
    rows(db, sql`SELECT * FROM product_sync_jobs WHERE status IN ${statusList}`),
    rows(db, sql`
      SELECT finished_at FROM product_sync_jobs WHERE status = 'completed' AND NOT dry_run
      ORDER BY finished_at DESC LIMIT 1
    `),
    rows(db, sql`
      SELECT count(*)::int AS total FROM product_sync_sources
      WHERE source = ${SOURCE} AND origin = 'imported' AND product_id IS NOT NULL
    `),
    rows(db, sql`
      SELECT * FROM product_sync_jobs ORDER BY created_at DESC, id DESC
      LIMIT ${listPageSize + 1} OFFSET ${(page - 1) * listPageSize}
    `),
  ]);
  return {
    ready: true, authorized: true, imageEnabled: config.direct || config.copy, storage, totalImported: total.total,
    active: presentJob(active), lastSuccess: success?.finished_at ?? null,
    history: history.slice(0, listPageSize).map(presentJob), more: history.length > listPageSize,
  };
}

export async function report(id, page) {
  await ensureSchema();
  const [job] = await rows(db, sql`SELECT * FROM product_sync_jobs WHERE id = ${id}`);
  if (!job) throw new SyncError('Synchronization report not found.', 404);
  const [entries, [retry]] = await Promise.all([
    rows(db, sql`
      SELECT e.id, e.url, e.outcome, e.reason, e.retryable,
        coalesce((
          SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name))
          FROM products p WHERE p.id = ANY(e.candidates)
        ), '[]') AS candidates
      FROM product_sync_entries e WHERE e.job_id = ${id}
      AND e.outcome IN ('failed', 'duplicate', 'reviewed', 'dismissed')
      ORDER BY e.id LIMIT ${listPageSize + 1} OFFSET ${(page - 1) * listPageSize}
    `),
    rows(db, sql`
      SELECT count(*)::int AS total FROM product_sync_entries WHERE job_id = ${id} AND outcome = 'failed' AND retryable
    `),
  ]);
  return { job: presentJob(job), entries: entries.slice(0, listPageSize), more: entries.length > listPageSize, retryable: retry.total };
}

export async function supplierProducts(page) {
  await ensureSchema();
  const products = await rows(db, sql`
    SELECT s.source_key AS id, s.url, s.product_id, s.origin, s.updated_at,
      p.name AS local_name, s.snapshot->>'name' AS supplier_name, s.snapshot->>'sku' AS sku,
      s.snapshot->>'selling' AS price, s.snapshot->>'regular' AS regular,
      s.snapshot->>'availability' AS availability, s.snapshot->'options' AS options
    FROM product_sync_sources s JOIN products p ON p.id = s.product_id
    WHERE s.source = ${SOURCE} ORDER BY s.source_key
    LIMIT ${listPageSize + 1} OFFSET ${(page - 1) * listPageSize}
  `);
  return { products: products.slice(0, listPageSize), more: products.length > listPageSize };
}

export async function reviewDuplicate(jobId, entryId, productId, config = syncConfig()) {
  await ensureSchema();
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${jobLock})`);
    const [active] = await rows(tx, sql`SELECT id FROM product_sync_jobs WHERE status IN ${statusList}`);
    if (active) throw new SyncError('Finish the active synchronization before reviewing duplicates.', 409);
    const [entry] = await rows(tx, sql`
      SELECT e.*, j.dry_run FROM product_sync_entries e JOIN product_sync_jobs j ON j.id = e.job_id
      WHERE e.id = ${entryId} AND e.job_id = ${jobId} AND e.outcome = 'duplicate' FOR UPDATE OF e
    `);
    if (!entry) throw new SyncError('This duplicate is no longer awaiting review.', 404);
    if (entry.dry_run) throw new SyncError('Dry-run reports do not change product links.', 409);
    if (!storageAllows(await measureStorage(config, tx), 8192)) throw new SyncError(storageStopMessage(config), 409);
    if (productId) {
      if (!entry.candidates?.includes(productId)) throw new SyncError('Choose a reported candidate.', 400);
      const [linked] = await rows(tx, sql`
        INSERT INTO product_sync_sources (source, source_key, url, product_id, origin, fingerprint, snapshot)
        SELECT ${SOURCE}, ${entry.source_key}, ${entry.source_url || entry.url}, p.id, 'manual', '', '{}'::jsonb
        FROM products p WHERE p.id = ${productId} ON CONFLICT DO NOTHING RETURNING product_id
      `);
      if (!linked) throw new SyncError('The product or supplier item is already linked, or the product was deleted.', 409);
    } else {
      const [ignored] = await rows(tx, sql`
        INSERT INTO product_sync_sources (source, source_key, url, origin, fingerprint, snapshot)
        VALUES (${SOURCE}, ${entry.source_key}, ${entry.source_url || entry.url}, 'ignored', '', '{}'::jsonb)
        ON CONFLICT DO NOTHING RETURNING source_key
      `);
      if (!ignored) throw new SyncError('This supplier item already has a saved decision.', 409);
    }
    await tx.execute(sql`
      UPDATE product_sync_entries SET outcome = ${productId ? 'reviewed' : 'dismissed'},
        reason = ${productId ? 'Linked by an administrator.' : 'Excluded from future imports by an administrator.'} WHERE id = ${entryId}
    `);
    return { success: true };
  });
}

export async function pruneHistory(config) {
  await db.execute(sql`
    WITH last_success AS (
      SELECT id FROM product_sync_jobs WHERE status = 'completed' AND NOT dry_run ORDER BY finished_at DESC LIMIT 1
    )
    DELETE FROM product_sync_jobs WHERE id IN (
      SELECT id FROM product_sync_jobs WHERE finished_at < now() - make_interval(days => ${config.retention})
      AND status NOT IN ${statusList} AND id NOT IN (SELECT id FROM last_success)
      ORDER BY finished_at LIMIT 50
    )
  `);
  await db.execute(sql`
    DELETE FROM product_sync_entries WHERE id IN (
      SELECT e.id FROM product_sync_entries e JOIN product_sync_jobs j ON j.id = e.job_id
      WHERE j.status IN ('completed', 'errors', 'failed')
      AND (e.outcome NOT IN ('failed', 'duplicate', 'reviewed', 'dismissed')
        OR j.finished_at < now() - make_interval(days => ${config.retention}))
      ORDER BY e.id LIMIT 2000
    )
  `);
}
