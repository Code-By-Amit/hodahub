import { z } from 'zod';
import { ApiResponse, routeHandler } from '@/lib/route-handler';
import { report, reviewDuplicate } from '@/lib/product-sync/jobs';
import { withSyncErrors } from '@/lib/product-sync/http';

export const dynamic = 'force-dynamic';
const paramsSchema = z.object({ id: z.uuid() });

export const GET = routeHandler({
  adminOnly: true,
  paramsSchema,
  querySchema: z.object({ page: z.coerce.number().int().min(1).max(2000).default(1) }),
  handler: withSyncErrors(async ({ params, query }) => ApiResponse.success(await report(params.id, query.page))),
});

export const PATCH = routeHandler({
  adminOnly: true,
  paramsSchema,
  schema: z.object({ entryId: z.string().regex(/^[1-9]\d{0,17}$/), productId: z.uuid().nullable() }),
  rateLimit: { keyPrefix: 'admin-product-sync-review', points: 20, duration: 60 },
  handler: withSyncErrors(async ({ params, data }) => ApiResponse.success(await reviewDuplicate(params.id, data.entryId, data.productId))),
});
