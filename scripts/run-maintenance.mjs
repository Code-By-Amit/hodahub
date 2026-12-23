import { pathToFileURL } from 'node:url';

const tasks = {
  cleanup: { path: '/api/orders/cleanup', timeout: 120_000 },
  tracking: { path: '/api/cron/sync-shipment-tracking', timeout: 900_000 },
  'product-sync': { path: '/api/cron/product-sync', timeout: 30_000 },
};

export async function runMaintenance(task, env = process.env, request = fetch) {
  if (!Object.hasOwn(tasks, task)) throw new Error('Choose cleanup, tracking or product-sync.');
  if (!env.CRON_SECRET) throw new Error('CRON_SECRET is required.');
  if (!env.MAINTENANCE_BASE_URL || !URL.canParse(env.MAINTENANCE_BASE_URL)) throw new Error('MAINTENANCE_BASE_URL is required.');

  const base = new URL(env.MAINTENANCE_BASE_URL);
  const railwayPrivate = base.protocol === 'http:' && /^[a-z0-9-]+\.railway\.internal$/i.test(base.hostname);
  if ((!railwayPrivate && base.protocol !== 'https:') || base.username || base.password || base.search || base.hash || base.pathname !== '/') {
    throw new Error('Use an HTTPS origin or a Railway private HTTP origin.');
  }

  const { path, timeout } = tasks[task];
  const response = await request(new URL(path, base), {
    method: 'GET',
    headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Maintenance request failed with HTTP ${response.status}.`);
  }

  const result = await response.json();
  // Logs contain summary counts only, never order IDs, AWBs or credentials.
  return {
    task,
    status: response.status,
    ...(Number.isFinite(result.cleanedCount) ? { cleanedCount: result.cleanedCount } : {}),
    ...(Number.isFinite(result.updatedCount) ? { updatedCount: result.updatedCount } : {}),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await runMaintenance(process.argv[2])));
  } catch (error) {
    console.error('Maintenance failed:', error.message);
    process.exitCode = 1;
  }
}
