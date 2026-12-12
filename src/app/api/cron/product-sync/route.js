import { timingSafeEqual } from 'node:crypto';
import { ApiResponse } from '@/lib/route-handler';
import { queueWorker } from '@/lib/product-sync/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export function GET(request) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from(`Bearer ${secret}`);
  const requested = Buffer.from(request.headers.get('authorization') || '');
  if (!secret || requested.length !== expected.length || !timingSafeEqual(requested, expected)) {
    return ApiResponse.unauthorized('Unauthorized cron request');
  }
  queueWorker();
  return ApiResponse.success({ accepted: true }, 202);
}

export const POST = GET;
