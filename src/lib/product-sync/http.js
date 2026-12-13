import { after } from 'next/server';
import { ApiResponse } from '@/lib/route-handler';
import { SyncError, syncContinuationUrl } from './config.js';
import { runProductSync } from './runner.js';

export const canRunLocalWorker = process.env.NODE_ENV === 'development';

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
      const { state } = await runProductSync({ localWorker: canRunLocalWorker });
      if (state !== 'checkpointed' || process.env.VERCEL_ENV !== 'production' ||
        process.env.PRODUCT_SYNC_CHAIN_WORKERS === 'false' || !process.env.CRON_SECRET) return;
      const endpoint = syncContinuationUrl(process.env.NEXT_PUBLIC_APP_URL);
      if (!endpoint) {
        console.warn('Product sync continuation needs a valid HTTPS app URL.');
        return;
      }
      const response = await fetch(endpoint, {
        method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(4500),
        headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
      });
      if (!response.ok) console.warn('Product sync continuation is waiting for the next scheduler invocation.');
    } catch (error) {
      console.error('Product sync worker unavailable:', error.cause?.code || error.code || error.name);
    }
  });
}
