import { after } from 'next/server';
import { ApiResponse } from '@/lib/route-handler';
import { SyncError } from './config.js';
import { runProductSync } from './runner.js';

export function withSyncErrors(handler) {
  return async (context) => {
    try {
      return await handler(context);
    } catch (error) {
      if (error instanceof SyncError) return ApiResponse.error(error.message, error.status);
      throw error;
    }
  };
}

export function queueWorker() {
  after(async () => {
    try {
      const { state } = await runProductSync();
      if (state !== 'checkpointed' || process.env.VERCEL_ENV !== 'production' ||
        process.env.PRODUCT_SYNC_CHAIN_WORKERS === 'false' || !process.env.CRON_SECRET) return;
      const origin = new URL(process.env.NEXT_PUBLIC_APP_URL);
      if (origin.protocol !== 'https:' || origin.username || origin.password) return;
      const response = await fetch(new URL('/api/cron/product-sync', origin), {
        method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(4500),
        headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
      });
      if (!response.ok) console.warn('Product sync continuation is waiting for the next scheduler invocation.');
    } catch (error) {
      console.error('Product sync worker unavailable:', error.cause?.code || error.code || error.name);
    }
  });
}
