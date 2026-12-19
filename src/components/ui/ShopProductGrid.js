'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, RefreshCw } from 'lucide-react';
import ProductCard from '@/components/ui/ProductCard';

export const productGridClass = 'grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4';

function SkeletonCards({ count }) {
  return Array.from({ length: count }, (_, index) => (
    <div key={index} aria-hidden="true" className="overflow-hidden rounded-xl border border-warm-200 bg-white motion-safe:animate-pulse">
      <div className="aspect-square bg-warm-100 sm:aspect-[6/5]" />
      <div className="space-y-2 p-3">
        <div className="h-2.5 w-2/5 rounded bg-warm-100" />
        <div className="h-3 w-full rounded bg-warm-100" />
        <div className="h-3 w-3/4 rounded bg-warm-100" />
        <div className="h-4 w-1/2 rounded bg-warm-200" />
        <div className="h-9 w-full rounded-md bg-warm-100" />
      </div>
    </div>
  ));
}

export function ProductGridSkeleton({ count = 10 }) {
  return (
    <div className={productGridClass} role="status" aria-label="Loading products">
      <SkeletonCards count={count} />
    </div>
  );
}

export default function ShopProductGrid({ listing, emptyState }) {
  return <ProductGrid key={listing.listingKey} listing={listing} emptyState={emptyState} />;
}

function ProductGrid({ listing, emptyState }) {
  const { products, pagination, pageCount, firstPage, hasNextPage, isLoading, isFetchingNextPage,
    isFetchNextPageError, isError, error, isFetching, fetchNextPage, refetch } = listing;
  const sentinel = useRef(null);
  const pendingRequest = useRef(false);
  // Limit each automatic run so the footer remains accessible in large catalogs.
  const [automaticUntil, setAutomaticUntil] = useState(() => Math.max(3, pageCount));

  const loadNext = async () => {
    if (!hasNextPage || isFetching || pendingRequest.current) return;
    pendingRequest.current = true;
    try { await fetchNextPage({ cancelRefetch: false }); } finally { pendingRequest.current = false; }
  };

  useEffect(() => {
    if (!sentinel.current || !hasNextPage || isFetching || isFetchNextPageError ||
      pageCount >= automaticUntil || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || pendingRequest.current) return;
      pendingRequest.current = true;
      fetchNextPage({ cancelRefetch: false }).finally(() => { pendingRequest.current = false; });
    }, { rootMargin: '0px 0px 300px 0px' });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [hasNextPage, isFetching, isFetchNextPageError, pageCount, automaticUntil, fetchNextPage]);

  if (isLoading) return <ProductGridSkeleton />;
  if (isError && products.length === 0) {
    return (
      <div className="rounded-xl border border-warm-200 bg-white p-8 text-center" role="alert">
        <h3 className="text-sm font-semibold text-warm-900">Products couldn’t be loaded</h3>
        <p className="mt-2 text-xs leading-5 text-warm-600">{error?.status === 400 ? error.message : 'Please try again.'}</p>
        <button type="button" onClick={() => refetch()} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg bg-warm-900 px-4 text-sm font-medium text-white">
          <RefreshCw className="h-4 w-4" /> Try again
        </button>
      </div>
    );
  }
  if (products.length === 0) return emptyState;

  const total = pagination.total;
  const shown = products.length;
  const start = (firstPage - 1) * pagination.limit;
  const end = start + shown;

  return (
    <section aria-label="Products" className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-warm-600" aria-live="polite">
          Showing <span className="font-semibold text-warm-900">{start > 0 ? `${(start + 1).toLocaleString('en-IN')}–${end.toLocaleString('en-IN')}` : shown.toLocaleString('en-IN')}</span> of {Number(total).toLocaleString('en-IN')} products
        </p>
      </div>
      <div className={productGridClass} aria-busy={isFetchingNextPage}>
        {products.map((product) => <ProductCard key={product.id} product={product} />)}
        {isFetchingNextPage && <SkeletonCards count={Math.min(10, Math.max(1, total - end))} />}
      </div>
      <div ref={sentinel} className="h-px" aria-hidden="true" />
      <div className="mt-5 flex flex-col items-center gap-3 py-5 text-center">
        <div className="h-1 w-36 overflow-hidden rounded-full bg-warm-100" aria-hidden="true">
          <div className="h-full rounded-full bg-warm-900 transition-all" style={{ width: `${Math.min(100, total ? end / total * 100 : 0)}%` }} />
        </div>
        <p className="text-xs text-warm-500" role="status">
          {isFetchingNextPage ? 'Loading more products…' : isFetchNextPageError ? 'Couldn’t load the next products. Please try again.' : hasNextPage ? `${shown.toLocaleString('en-IN')} products loaded` : 'You’ve reached the end of the results.'}
        </p>
        {hasNextPage && (
          <button type="button" disabled={isFetching} onClick={() => { setAutomaticUntil(pageCount + 3); loadNext(); }}
            className="inline-flex min-h-11 w-full max-w-64 items-center justify-center gap-2 rounded-lg border border-warm-900 bg-white px-5 text-sm font-semibold text-warm-900 transition-colors hover:bg-warm-50 disabled:cursor-not-allowed disabled:opacity-50">
            {isFetchNextPageError ? <RefreshCw className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />}
            {isFetchingNextPage ? 'Loading…' : isFetchNextPageError ? 'Retry loading' : 'Load more products'}
          </button>
        )}
        <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })}
          className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-warm-600 hover:text-warm-900">
          <ArrowUp className="h-3.5 w-3.5" /> Back to top
        </button>
      </div>
    </section>
  );
}
