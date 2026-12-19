'use client';

import { useState, Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import ShopProductGrid, { ProductGridSkeleton } from '@/components/ui/ShopProductGrid';
import Breadcrumbs from '@/components/ui/Breadcrumbs';
import FilterPanel, { AppliedFilterChips, CatalogFilterToolbar } from '@/components/ui/FilterPanel';
import Modal from '@/components/ui/Modal';
import { Frown, Package, FolderTree } from 'lucide-react';
import useShopProducts from '@/hooks/useShopProducts';
import useShopCategories from '@/hooks/useShopCategories';
import useShopBrands from '@/hooks/useShopBrands';
import { categoriesApi } from '@/lib/apiClient/categories.api';

const sortOptions = [
  { label: 'Newest Arrivals', value: 'newest' },
  { label: 'Price: Low to High', value: 'price-asc' },
  { label: 'Price: High to Low', value: 'price-desc' },
  { label: 'Top Rated', value: 'top-rated' },
  { label: 'Best Sellers', value: 'best-sellers' },
];

function CategoryDetailContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawSlug = params?.slug;
  const slug = Array.isArray(rawSlug) ? rawSlug[0] : (rawSlug || '');

  const currentSort = searchParams.get('sort') || 'newest';
  const currentBrand = searchParams.get('brand') || '';
  const currentMinPrice = searchParams.get('minPrice') || '';
  const currentMaxPrice = searchParams.get('maxPrice') || '';
  const currentMinRating = searchParams.get('minRating') || '';
  const currentPage = parseInt(searchParams.get('page') || '1', 10);

  const [showFilters, setShowFilters] = useState(false);

  // Paginated and filtered products via React Query hook
  const listing = useShopProducts({
    page: currentPage,
    sort: currentSort,
    category: slug,
    brand: currentBrand,
    minPrice: currentMinPrice,
    maxPrice: currentMaxPrice,
    minRating: currentMinRating,
    enabled: Boolean(slug),
  });
  const { pagination } = listing;

  // Category metadata, subcategories and breadcrumbs
  const { allCategories: categories } = useShopCategories();
  const { brands } = useShopBrands(slug);
  const categoryQuery = useQuery({
    queryKey: ['category', slug],
    queryFn: ({ signal }) => categoriesApi.getBySlug(slug, { signal, includeProducts: false }),
    enabled: Boolean(slug),
    staleTime: 2 * 60 * 1000,
    retry: (failures, error) => failures < 1 && error?.status !== 404,
  });
  const { category, subcategories = [], breadcrumbs: apiBreadcrumbs = [] } = categoryQuery.data || {};
  const categoryLoading = categoryQuery.isLoading;

  function updateFilters(updates) {
    const nextParams = new URLSearchParams(searchParams.toString());
    const targetCategory = 'category' in updates ? updates.category : slug;
    Object.entries(updates).forEach(([key, value]) => {
      if (key === 'category') return;
      if (value !== undefined && value !== null && value !== '') {
        nextParams.set(key, value);
      } else {
        nextParams.delete(key);
      }
    });
    nextParams.delete('category');

    if (!('page' in updates)) {
      nextParams.set('page', '1');
    }

    const qs = nextParams.toString();
    const destination = targetCategory ? `/categories/${encodeURIComponent(targetCategory)}` : '/products';
    router.push(`${destination}${qs ? `?${qs}` : ''}`);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function clearFilters() {
    updateFilters({ brand: '', minPrice: '', maxPrice: '', minRating: '' });
  }

  const hasFilters = Boolean(currentBrand || currentMinPrice || currentMaxPrice || currentMinRating);

  const filterProps = {
    onApplyFilters: updateFilters,
    onApplied: () => setShowFilters(false),
    onClear: clearFilters,
    hasFilters,
    categories,
    brands,
    currentCategory: category?.slug || slug,
    scopeCategory: category?.slug || slug,
    currentBrand,
    minPrice: currentMinPrice,
    maxPrice: currentMaxPrice,
    minRating: currentMinRating,
    showRating: true,
  };

  if (categoryLoading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-4">
        <div className="h-3 w-32 bg-warm-100 rounded-md animate-pulse" />
        <div className="h-6 w-52 bg-warm-100 rounded-lg animate-pulse" />
        <ProductGridSkeleton />
      </div>
    );
  }

  if (!category) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12 text-center">
        <Frown className="w-8 h-8 mx-auto text-warm-300 mb-2" />
        <h2 className="text-base font-bold text-warm-900 mb-1.5">Category Not Found</h2>
        <p className="text-[11px] text-warm-500 mb-4">The category you are looking for may have been removed or renamed.</p>
        <Link
          href="/categories"
          className="px-4 py-2 bg-warm-900 text-white text-[11px] font-semibold rounded-md hover:bg-warm-800 transition-colors"
        >
          Browse All Categories
        </Link>
      </div>
    );
  }

  const breadcrumbItems = [
    { label: 'Categories', href: '/categories' },
    ...apiBreadcrumbs.map((crumb, idx) =>
      idx === apiBreadcrumbs.length - 1
        ? { label: crumb.name }
        : { label: crumb.name, href: `/categories/${crumb.slug}` }
    ),
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-4">
      {/* Breadcrumbs */}
      <Breadcrumbs items={breadcrumbItems} />

      {/* Category Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-warm-200/80 pb-3">
        <div>
          <h1 className="text-base mt-2 font-bold text-warm-900 tracking-tight">
            {category.name}
          </h1>
          <p className="text-[11px] text-warm-500 mt-0.5">
            Explore items in {category.name} ({pagination.total} item{pagination.total !== 1 ? 's' : ''})
          </p>
        </div>

        {/* Toolbar & Sort */}
        <CatalogFilterToolbar sort={currentSort} sortOptions={sortOptions} onSort={(value) => updateFilters({ sort: value })}
          onOpenFilters={() => setShowFilters(true)} hasFilters={hasFilters} />
      </div>

      {/* Subcategories */}
      {subcategories.length > 0 && (
        <div className="space-y-1.5">
          <h2 className="text-[10px] font-bold uppercase tracking-wider text-warm-700 flex items-center gap-1">
            <FolderTree className="w-3 h-3 text-warm-900" />
            Subcategories
          </h2>
          <div className="flex gap-1.5 overflow-x-auto scrollbar-hide pb-1.5">
            {subcategories.map((sub) => (
              <Link
                key={sub.id}
                href={`/categories/${sub.slug}`}
                className="shrink-0 px-3 py-1.5 bg-white border border-warm-200 rounded-md text-[11px] font-semibold text-warm-800 hover:border-warm-900 hover:text-warm-900 transition-colors shadow-2xs"
              >
                {sub.name}
              </Link>
            ))}
          </div>
        </div>
      )}

      <AppliedFilterChips {...filterProps} />

      {/* Main Content Layout */}
      <div className="flex gap-5 items-start">
        {/* Sticky Desktop Filter Sidebar */}
        <aside className="hidden lg:block w-56 xl:w-60 shrink-0 sticky top-20">
          <div className="rounded-xl border border-warm-200 bg-white shadow-2xs max-h-[min(70dvh,calc(100dvh-12rem))] overflow-y-auto scrollbar-thin">
            <FilterPanel {...filterProps} />
          </div>
        </aside>

        {/* Product List Content */}
        <div className="flex-1 min-w-0">
          <ShopProductGrid listing={listing} emptyState={
            <div className="bg-white border border-warm-200 rounded-lg p-8 text-center my-4">
              <Package className="w-8 h-8 mx-auto text-warm-300 mb-2" />
              <h3 className="text-[14px] font-bold text-warm-900 mb-1">No products match filters</h3>
              <p className="text-[11px] text-warm-500 max-w-sm mx-auto mb-4">
                Try loosening your filter options or clear them to view all items.
              </p>
              <button
                onClick={clearFilters}
                className="px-3 py-1.5 bg-warm-900 text-white text-[11px] font-semibold rounded-md hover:bg-warm-800 transition-colors"
              >
                Clear All Filters
              </button>
            </div>
          } />
        </div>
      </div>

      {/* Mobile Drawer */}
      <Modal isOpen={showFilters} onClose={() => setShowFilters(false)} title="Filters" size="drawer" contentClassName="p-0">
        <FilterPanel {...filterProps} inDrawer />
      </Modal>
    </div>
  );
}

export default function CategoryDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-4">
          <div className="h-3 w-32 bg-warm-100 rounded-md animate-pulse" />
          <div className="h-6 w-52 bg-warm-100 rounded-lg animate-pulse" />
          <ProductGridSkeleton />
        </div>
      }
    >
      <CategoryDetailContent />
    </Suspense>
  );
}
