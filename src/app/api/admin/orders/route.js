import { routeHandler, ApiResponse } from '@/lib/route-handler';
import { orderService } from '@/services/order.service';
import { manualAdminOrderSchema } from '@/lib/validations';

export const dynamic = 'force-dynamic';

export const GET = routeHandler({
  adminOnly: true,
  handler: async ({ query }) => {
    const page = parseInt(query.page || '1', 10);
    const limit = parseInt(query.limit || '20', 10);
    const status = query.status || '';
    const source = query.source || '';
    const search = query.search || '';

    const result = await orderService.getAdminOrders({ page, limit, status, source, search });
    return ApiResponse.success(result);
  },
});

export const POST = routeHandler({
  adminOnly: true,
  schema: manualAdminOrderSchema,
  handler: async ({ user, data }) => {
    const created = await orderService.createManualOrder({ adminId: user.id, data });
    return ApiResponse.created(created);
  },
});
