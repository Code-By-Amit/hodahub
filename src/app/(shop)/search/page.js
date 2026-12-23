'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import ShopProductGrid from '@/components/ui/ShopProductGrid';
import StoreImage from '@/components/ui/StoreImage';
import useShopProducts from '@/hooks/useShopProducts';
import Breadcrumbs from '@/components/ui/Breadcrumbs';
import FilterPanel, { AppliedFilterChips, CatalogFilterToolbar } from '@/components/ui/FilterPanel';
import Modal from '@/components/ui/Modal';
import { Search, Package } from 'lucide-react';
import { trackSearch as trackPixelSearch } from '@/lib/metaPixel';
import { trackSearch as trackGASearch } from '@/lib/ga';
import useShopCategories from '@/hooks/useShopCategories';
import useShopBrands from '@/hooks/useShopBrands';

const sortOptions = [
  { label: 'Relevance', value: 'newest' },
  { label: 'Price: Low to High', value: 'price-asc' },
  { label: 'Price: High to Low', value: 'price-desc' },
  { label: 'Top Rated', value: 'top-rated' },
];

function SearchContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const query = searchParams.get('q') || '';
  const currentSort = searchParams.get('sort') || 'newest';
  const currentCategory = searchParams.get('category') || '';
  const currentBrand = searchParams.get('brand') || '';
  const currentMinPrice = searchParams.get('minPrice') || '';
  const currentMaxPrice = searchParams.get('maxPrice') || '';
  const currentMinRating = searchParams.get('minRating') || '';
  const page = parseInt(searchParams.get('page') || '1');

  const { allCategories: categories } = useShopCategories();
  const { brands } = useShopBrands();
  const [showFilters, setShowFilters] = useState(false);

  const listing = useShopProducts({
    page,
    search: query,
    sort: currentSort,
    category: currentCategory,
    brand: currentBrand,
    minPrice: currentMinPrice,
    maxPrice: currentMaxPrice,
    minRating: currentMinRating,
  });
  const { pagination } = listing;

  function updateFilters(updates) {
    const params = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([key, value]) => {
      if (value) params.set(key, value);
      else params.delete(key);
    });
    if (!('page' in updates)) {
      params.set('page', '1');
    }
    router.push(`/search?${params.toString()}`);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function clearFilters() {
    updateFilters({ category: '', brand: '', minPrice: '', maxPrice: '', minRating: '' });
  }

  useEffect(() => {
    if (query.trim()) {
      trackPixelSearch(query.trim());
      trackGASearch(query.trim());
    }
  }, [query]);

  const hasFilters = Boolean(currentCategory || currentBrand || currentMinPrice || currentMaxPrice || currentMinRating);

  const filterProps = {
    onApplyFilters: updateFilters,
    onApplied: () => setShowFilters(false),
    onClear: clearFilters,
    hasFilters,
    categories,
    brands,
    currentCategory,
    currentBrand,
    minPrice: currentMinPrice,
    maxPrice: currentMaxPrice,
    minRating: currentMinRating,
    showRating: true,
  };

  const matchingCategories = query.trim()
    ? categories.filter((c) =>
        c.name.toLowerCase().includes(query.trim().toLowerCase())
      )
    : [];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <Breadcrumbs items={[{ label: 'Search' }]} />

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-warm-200/80 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-warm-900 tracking-tight">
            {query ? `Search results for "${query}"` : 'Search Catalog'}
          </h1>
          <p className="text-xs sm:text-sm text-warm-500 mt-1">
            {matchingCategories.length} category match{matchingCategories.length !== 1 ? 'es' : ''} &bull; {pagination.total} product{pagination.total !== 1 ? 's' : ''} found
          </p>
        </div>

        {/* Toolbar & Sort */}
        <CatalogFilterToolbar sort={currentSort} sortOptions={sortOptions} onSort={(value) => updateFilters({ sort: value })}
          onOpenFilters={() => setShowFilters(true)} hasFilters={hasFilters} />
      </div>

      {/* Matching Categories Section */}
      {matchingCategories.length > 0 && (
        <div className="bg-warm-50/70 border border-warm-200/80 rounded-xl p-4 sm:p-5 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-warm-800 flex items-center gap-2">
            <Package className="w-4 h-4 text-brand-600" />
            Matching Categories ({matchingCategories.length})
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {matchingCategories.map((cat) => (
              <Link
                key={cat.id}
                href={`/categories/${cat.slug}`}
                className="group flex items-center gap-3 p-2.5 bg-white border border-warm-200/90 rounded-lg hover:border-brand-500 hover:shadow-md transition-all"
              >
                {cat.imageUrl ? (
                  <StoreImage
                    src={cat.imageUrl}
                    alt={cat.name}
                    width={36} height={36}
                    className="w-9 h-9 rounded-md object-cover border border-warm-200 shrink-0 group-hover:scale-105 transition-transform"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-md bg-warm-100 text-warm-500 flex items-center justify-center shrink-0">
                    <Search className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-warm-900 group-hover:text-brand-600 truncate transition-colors">
                    {cat.name}
                  </p>
                  <p className="text-[10px] text-warm-400 truncate">Browse Category</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      <AppliedFilterChips {...filterProps} />

      {/* Layout Grid */}
      <div className="flex gap-5 items-start">
        <aside className="hidden lg:block w-56 xl:w-60 shrink-0 sticky top-20">
          <div className="rounded-xl border border-warm-200 bg-white shadow-2xs max-h-[min(70dvh,calc(100dvh-12rem))] overflow-y-auto scrollbar-thin">
            <FilterPanel {...filterProps} />
          </div>
        </aside>

        <div className="flex-1 min-w-0">
          <ShopProductGrid listing={listing} emptyState={query ? (
            <div className="bg-white border border-warm-200 rounded-xl p-12 text-center my-6">
              <Search className="w-12 h-12 mx-auto text-warm-300 mb-3" />
              <h3 className="text-base font-bold text-warm-900 mb-1">No products found matching &quot;{query}&quot;</h3>
              <p className="text-xs text-warm-500 max-w-sm mx-auto mb-6">
                Check for spelling errors or try searching with more general keywords or clearing filters.
              </p>
              <Link
                href="/products"
                className="px-5 py-2.5 bg-warm-900 text-white text-xs font-semibold rounded-lg hover:bg-warm-800 transition-colors inline-block"
              >
                Browse All Products
              </Link>
            </div>
          ) : (
            <div className="bg-white border border-warm-200 rounded-xl p-12 text-center my-6">
              <Search className="w-12 h-12 mx-auto text-warm-300 mb-3" />
              <h3 className="text-base font-bold text-warm-900 mb-1">Type a keyword to start searching</h3>
              <p className="text-xs text-warm-500 max-w-sm mx-auto mb-6">
                Search by product name, brand, category, or description.
              </p>
              <Link
                href="/products"
                className="px-5 py-2.5 bg-warm-900 text-white text-xs font-semibold rounded-lg hover:bg-warm-800 transition-colors inline-block"
              >
                Browse All Products
              </Link>
            </div>
          )} />
        </div>
      </div>

      {/* Mobile Drawer */}
      <Modal isOpen={showFilters} onClose={() => setShowFilters(false)} title="Filters" size="drawer" contentClassName="p-0">
        <FilterPanel {...filterProps} inDrawer />
      </Modal>
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto px-4 py-12">
          <div className="h-6 w-48 bg-warm-100 rounded animate-pulse" />
        </div>
      }
    >
      <SearchContent />
    </Suspense>
  );
}

