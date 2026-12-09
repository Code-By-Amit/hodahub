import { routeHandler, ApiResponse } from '@/lib/route-handler';
import { trackerShowcaseService } from '@/services/tracker-showcase.service';
import { trackerShowcaseSchema } from '@/lib/validations';

export const dynamic = 'force-dynamic';

export const GET = routeHandler({
  adminOnly: true,
  handler: async () => {
    const data = await trackerShowcaseService.getAdminShowcase();
    return ApiResponse.success(data, 200, {
      headers: { 'Cache-Control': 'no-store' },
    });
  },
});

export const PUT = routeHandler({
  adminOnly: true,
  schema: trackerShowcaseSchema,
  handler: async ({ data }) => {
    await trackerShowcaseService.updateSettings(data);
    const updated = await trackerShowcaseService.getAdminShowcase();
    return ApiResponse.success(updated, 200, {
      headers: { 'Cache-Control': 'no-store' },
    });
  },
});
