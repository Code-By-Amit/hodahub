'use client';

import { useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { productsApi } from '@/lib/apiClient/products.api';

export const SHOP_PAGE_SIZE = 30;

export function useShopProducts({
  page = 1,
  limit = SHOP_PAGE_SIZE,
  sort = 'newest',
  category = '',
  brand = '',
  minPrice = '',
  maxPrice = '',
  search = '',
  minRating = '',
  enabled = true,
} = {}) {
  const firstPage = Number.isSafeInteger(page) && page > 0 ? page : 1;
  const filters = { limit, sort, category, brand, minPrice, maxPrice, search, minRating };
  const query = useInfiniteQuery({
    enabled,
    queryKey: ['products', 'infinite', filters, firstPage],
    initialPageParam: firstPage,
    queryFn: ({ pageParam, signal }) => productsApi.getAll({ ...filters, page: pageParam }, { signal }),
    getNextPageParam: (lastPage) => {
      const pagination = lastPage?.pagination;
      if (!lastPage?.products?.length || !pagination || pagination.page >= pagination.totalPages) return undefined;
      return pagination.page + 1;
    },
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    retry: (failures, error) => failures < 1 && (!error?.status || error.status >= 500),
  });

  const products = useMemo(() => {
    const unique = new Map();
    for (const result of query.data?.pages || []) {
      for (const product of result.products || []) {
        if (!unique.has(product.id)) unique.set(product.id, product);
      }
    }
    return [...unique.values()];
  }, [query.data]);

  return {
    products,
    pagination: query.data?.pages.at(-1)?.pagination || { page: firstPage, limit, totalPages: 1, total: 0 },
    firstPage,
    pageCount: query.data?.pages.length || 0,
    listingKey: JSON.stringify([filters, firstPage]),
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    hasNextPage: query.hasNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
    isFetchNextPageError: query.isFetchNextPageError,
    fetchNextPage: query.fetchNextPage,
    refetch: query.refetch,
  };
}

export default useShopProducts;
