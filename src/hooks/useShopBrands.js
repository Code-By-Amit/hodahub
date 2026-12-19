'use client';

import { useQuery } from '@tanstack/react-query';
import { brandsApi } from '@/lib/apiClient/brands.api';

export function useShopBrands(category = '') {
  const query = useQuery({
    queryKey: ['brands', category],
    queryFn: async ({ signal }) => {
      const data = await brandsApi.getAll(category ? { category } : undefined, { signal });
      return data.brands || [];
    },
    staleTime: 10 * 60 * 1000, // 10 minutes cache
    gcTime: 30 * 60 * 1000,
  });

  return {
    brands: query.data || [],
    isLoading: query.isLoading,
    isError: query.isError,
  };
}

export default useShopBrands;
