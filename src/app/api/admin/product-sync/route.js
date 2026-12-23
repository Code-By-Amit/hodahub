import { z } from 'zod';
import { ApiResponse, routeHandler } from '@/lib/route-handler';
import { dashboard, startJob, stopJob, supplierProducts } from '@/lib/product-sync/jobs';
import { canRunLocalWorker, externalWorker, queueWorker, withSyncErrors } from '@/lib/product-sync/http';
import { measureStorage } from '@/lib/product-sync/storage';
import { syncConfig } from '@/lib/product-sync/config';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const jobId = z.uuid();
const actions = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), confirmed: z.literal(true), dryRun: z.literal(false).default(false),
    includeBoxes: z.boolean().default(true),
    localOnly: z.boolean().default(false), useSupplierImages: z.boolean().optional() }),
  z.object({ action: z.literal('stop'), jobId }),
  z.object({ action: z.literal('resume'), jobId }),
  z.object({ action: z.literal('retry'), jobId }),
  z.object({ action: z.literal('continue') }),
]);

export const GET = routeHandler({
  adminOnly: true,
  querySchema: z.object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    view: z.enum(['report', 'products', 'storage']).default('report'),
  }),
  handler: withSyncErrors(async ({ query }) => {
    if (query.view === 'storage') return ApiResponse.success(await measureStorage(syncConfig()));
    if (query.view === 'products') return ApiResponse.success(await supplierProducts(query.page));
    return ApiResponse.success({ ...await dashboard(query.page), canRunLocalWorker, externalWorker });
  }),
});

export const POST = routeHandler({
  adminOnly: true,
  schema: actions,
  rateLimit: { keyPrefix: 'admin-product-sync', points: 20, duration: 60 },
  handler: withSyncErrors(async ({ user, data }) => {
    if (data.action === 'stop') return ApiResponse.success(await stopJob(data.jobId));
    if (data.action === 'continue') {
      queueWorker();
      return ApiResponse.success({ accepted: true }, 202);
    }
    const job = await startJob(user, data.action, { ...data, fullCatalog: data.action === 'start' });
    if (!job.localOnly || canRunLocalWorker) queueWorker();
    return ApiResponse.success(job, 202);
  }),
});
