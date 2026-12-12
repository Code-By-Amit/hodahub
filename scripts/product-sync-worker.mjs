import { setTimeout as wait } from 'node:timers/promises';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local', quiet: true });
const { runProductSync } = await import('../src/lib/product-sync/runner.js');
let stopping = false;
process.on('SIGINT', () => { stopping = true; });
process.on('SIGTERM', () => { stopping = true; });
try {
  do {
    const { state } = await runProductSync();
    if (process.argv.includes('--once') || state === 'disabled') break;
    await wait(state === 'idle' ? 10_000 : 1500);
  } while (!stopping);
} catch (error) {
  console.error('Product sync worker could not run:', error.cause?.code || error.code || error.name);
  process.exitCode = 1;
} finally {
  await globalThis.pgPool?.end();
}
