import { api, toQueryString } from './client';
import { guestOrderQuery } from './guest-order-query';

export const ordersApi = {
  // Customer endpoints
  getAll: (opts) => api.get('/api/orders', opts),

  getById: (id, params, opts) => {
    const qs = toQueryString(params);
    return api.get(`/api/orders/${id}${qs ? `?${qs}` : ''}`, opts);
  },

  create: (data, opts) => api.post('/api/orders', data, opts),

  cancel: (id, data, opts) => api.post(`/api/orders/${id}/cancel${guestOrderQuery()}`, data, opts),

  returnOrder: (id, data, opts) => api.post(`/api/orders/${id}/return${guestOrderQuery()}`, data, opts),

  getTracking: (id, params, opts) => {
    const qs = toQueryString(params);
    return api.get(`/api/orders/${id}/tracking${qs ? `?${qs}` : ''}`, opts);
  },

  trackByAwb: (awb, opts) => api.get(`/api/tracking/awb?awb=${encodeURIComponent(awb)}`, opts),

  // Admin endpoints
  getAdmin: (params, opts) => {
    const qs = toQueryString(params);
    return api.get(`/api/admin/orders${qs ? `?${qs}` : ''}`, opts);
  },

  getAdminById: (id, opts) => api.get(`/api/admin/orders/${id}`, opts),

  createManual: (data, opts) => api.post('/api/admin/orders', data, opts),

  takeAction: (id, data, opts) => api.post(`/api/admin/orders/${id}/action`, data, opts),

  pack: (id, data, opts) => api.post(`/api/admin/orders/${id}/pack`, data, opts),

  createShipment: (id, data, opts) => api.post(`/api/admin/orders/${id}/shipment`, data, opts),

  manualAwb: (id, data, opts) => api.post(`/api/admin/orders/${id}/manual-awb`, data, opts),
  updateManualTracking: (id, data, opts) => api.post(`/api/admin/orders/${id}/manual-tracking`, data, opts),
  createTrackingLink: (id, opts) => api.post(`/api/admin/orders/${id}/tracking-link`, {}, opts),

  testShipment: (id, opts) => api.post(`/api/admin/orders/${id}/test-shipment`, {}, opts),
};

export default ordersApi;
