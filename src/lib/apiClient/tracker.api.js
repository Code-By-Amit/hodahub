import { api } from './client';

export const trackerApi = {
  getRecommendations: (opts) => api.get('/api/tracker-recommendations', opts),
  getAdminShowcase: (opts) => api.get('/api/admin/tracker-showcase', opts),
  updateAdminShowcase: (data, opts) => api.put('/api/admin/tracker-showcase', data, opts),
};

export default trackerApi;
