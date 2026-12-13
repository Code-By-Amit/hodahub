import { setTimeout as wait } from 'node:timers/promises';
import dotenv from 'dotenv';
import { sql } from 'drizzle-orm';
import { SyncError } from '../src/lib/product-sync/config.js';

dotenv.config({ path: '.env.local', quiet: true });
const { runProductSync } = await import('../src/lib/product-sync/runner.js');
const { db } = await import('../src/lib/db/index.js');
const { rows, startJob } = await import('../src/lib/product-sync/jobs.js');
const args = process.argv.slice(2);
let stopping = false;
process.on('SIGINT', () => { stopping = true; });
process.on('SIGTERM', () => { stopping = true; });
try {
  let jobId;
  if (args.includes('--start')) {
    const email = args.find((arg) => arg.startsWith('--admin='))?.slice('--admin='.length);
    if (!email) throw new SyncError('Pass --admin=EMAIL for a HodaHub admin account.');
    const [admin] = await rows(db, sql`SELECT id, name FROM users WHERE lower(email) = lower(${email}) AND role = 'admin'`);
    if (!admin) throw new SyncError('The selected HodaHub admin was not found.');
    const job = await startJob(admin, 'start', { dryRun: false, fullCatalog: true, localOnly: true,
      includeBoxes: true, useSupplierImages: args.includes('--supplier-images') });
    jobId = job.id;
    console.log(`Queued full catalog sync ${jobId}. View its progress in Admin → Product Sync Report.`);
  }
  let lastProgress;
  do {
    const { state } = await runProductSync({ localWorker: true });
    const [job] = await rows(db, sql`
      SELECT status, phase, reason, counters FROM product_sync_jobs
      WHERE ${jobId ? sql`id = ${jobId}` : sql`status IN ('pending','running')`} LIMIT 1
    `);
    const progress = job ? JSON.stringify({ status: job.status, phase: job.phase, ...job.counters,
      ...(job.reason ? { reason: job.reason } : {}) }) : state;
    if (progress !== lastProgress) console.log(progress);
    lastProgress = progress;
    if (args.includes('--once') || (jobId && !['pending', 'running'].includes(job?.status))) break;
    await wait(state === 'idle' ? 10_000 : 1500);
  } while (!stopping);
} catch (error) {
  const message = error instanceof SyncError ? error.message : error.cause?.code || error.code || error.name;
  console.error('Product sync worker could not run:', message);
  process.exitCode = 1;
} finally {
  await globalThis.pgPool?.end();
}
