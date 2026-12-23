import test from 'node:test';
import assert from 'node:assert/strict';
import { runMaintenance } from '../scripts/run-maintenance.mjs';
import { workerContinuationUrl } from '../src/lib/product-sync/config.js';

const railway = { RAILWAY_ENVIRONMENT_ID: 'test', RAILWAY_PRIVATE_DOMAIN: 'hodahub.railway.internal', PORT: '3000' };

test('product worker chains to the current Railway service and preserves Vercel behavior', () => {
  assert.equal(workerContinuationUrl({ ...railway, NEXT_PUBLIC_APP_URL: 'https://www.hodahub.in' }).href,
    'http://hodahub.railway.internal:3000/api/cron/product-sync');
  assert.equal(workerContinuationUrl({ RAILWAY_ENVIRONMENT_ID: 'test', RAILWAY_PUBLIC_DOMAIN: 'hodahub.up.railway.app' }).href,
    'https://hodahub.up.railway.app/api/cron/product-sync');
  assert.equal(workerContinuationUrl({ VERCEL_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://hodahub.in' }).href,
    'https://www.hodahub.in/api/cron/product-sync');
  assert.equal(workerContinuationUrl({ ...railway, PRODUCT_SYNC_EXTERNAL_WORKER: 'true' }), null);
  assert.equal(workerContinuationUrl({ ...railway, PRODUCT_SYNC_CHAIN_WORKERS: 'false' }), null);
  assert.equal(workerContinuationUrl({ NEXT_PUBLIC_APP_URL: 'https://www.hodahub.in' }), null);
});

test('scheduled maintenance uses the correct protected endpoint and reports only counts', async () => {
  const env = { CRON_SECRET: 'test-secret', MAINTENANCE_BASE_URL: 'http://hodahub.railway.internal:3000' };
  for (const [task, path] of [['cleanup', '/api/orders/cleanup'], ['tracking', '/api/cron/sync-shipment-tracking'], ['product-sync', '/api/cron/product-sync']]) {
    const result = await runMaintenance(task, env, async (url, options) => {
      assert.equal(url.href, env.MAINTENANCE_BASE_URL + path);
      assert.equal(options.headers.Authorization, 'Bearer test-secret');
      assert.equal(options.redirect, 'error');
      return Response.json({ updatedCount: 2, syncLogs: [{ awbNumber: 'private' }] });
    });
    assert.deepEqual(result, { task, status: 200, updatedCount: 2 });
  }
  const never = () => assert.fail('An invalid request must not be sent');
  await assert.rejects(runMaintenance('unknown', env, never), /Choose/);
  await assert.rejects(runMaintenance('cleanup', { ...env, CRON_SECRET: '' }, never), /CRON_SECRET/);
  await assert.rejects(runMaintenance('cleanup', { ...env, MAINTENANCE_BASE_URL: 'http://example.com' }, never), /origin/);
  await assert.rejects(runMaintenance('cleanup', env, async () => new Response(null, { status: 401 })), /HTTP 401/);
});
