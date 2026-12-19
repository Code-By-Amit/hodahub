'use client';

import { useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import ShopProductGrid from '@/components/ui/ShopProductGrid';
import Breadcrumbs from '@/components/ui/Breadcrumbs';
import FilterPanel, { AppliedFilterChips, CatalogFilterToolbar } from '@/components/ui/FilterPanel';
import Modal from '@/components/ui/Modal';
import { Package } from 'lucide-react';
import useShopProducts from '@/hooks/useShopProducts';
import useShopCategories from '@/hooks/useShopCategories';
import useShopBrands from '@/hooks/useShopBrands';

const sortOptions = [
  { label: 'Newest Arrivals', value: 'newest' },
  { label: 'Price: Low to High', value: 'price-asc' },
  { label: 'Price: High to Low', value: 'price-desc' },
  { label: 'Top Rated', value: 'top-rated' },
  { label: 'Best Sellers', value: 'best-sellers' },
];

export default function ProductsPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [showFilters, setShowFilters] = useState(false);

  const currentSort = searchParams.get('sort') || 'newest';
  const currentCategory = searchParams.get('category') || '';
  const currentBrand = searchParams.get('brand') || '';
  const currentMinPrice = searchParams.get('minPrice') || '';
  const currentMaxPrice = searchParams.get('maxPrice') || '';
  const currentMinRating = searchParams.get('minRating') || '';
  const currentPage = parseInt(searchParams.get('page') || '1');

  const { allCategories: categories } = useShopCategories();
  const { brands } = useShopBrands();

  const listing = useShopProducts({
    page: currentPage,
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
    router.push(`/products?${params.toString()}`);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function clearFilters() {
    updateFilters({ category: '', brand: '', minPrice: '', maxPrice: '', minRating: '' });
  }

  const selectedCategoryObj = categories.find((c) => c.slug === currentCategory);
  const selectedBrandObj = brands.find((b) => (b.slug || b.name) === currentBrand);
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

  const pageTitle = selectedCategoryObj
    ? selectedCategoryObj.name
    : selectedBrandObj
      ? `${selectedBrandObj.name} Products`
      : currentSort === 'newest'
        ? 'New Arrivals'
        : currentSort === 'best-sellers'
          ? 'Best Sellers'
          : 'All Products';

  const pageSubtitle = selectedCategoryObj
    ? `Explore our collection of ${selectedCategoryObj.name.toLowerCase()} items (${pagination.total} total)`
    : selectedBrandObj
      ? `Browse authentic products from ${selectedBrandObj.name} (${pagination.total} total)`
      : currentSort === 'newest'
        ? `Discover the latest additions to our storefront (${pagination.total} total)`
        : currentSort === 'best-sellers'
          ? `Browse our top-rated customer favorite products (${pagination.total} total)`
          : `Explore quality curated items for your home and lifestyle (${pagination.total} total)`;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-4">
      {/* Breadcrumb Navigation */}
      <Breadcrumbs items={[{ label: pageTitle, href: '/products' }]} />

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-warm-200/80 pb-3">
        <div>
          <h1 className="text-md font-bold text-warm-900 tracking-tight">
            {pageTitle}
          </h1>
          <p className="text-[11px] text-warm-500 mt-0.5">
            {pageSubtitle}
          </p>
        </div>

        {/* Toolbar & Sort */}
        <CatalogFilterToolbar sort={currentSort} sortOptions={sortOptions} onSort={(value) => updateFilters({ sort: value })}
          onOpenFilters={() => setShowFilters(true)} hasFilters={hasFilters} />
      </div>

      <AppliedFilterChips {...filterProps} />

      {/* Main Grid Layout */}
      <div className="flex gap-5 items-start">
        {/* Desktop Filter Sidebar */}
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
              <h3 className="text-sm font-bold text-warm-900 mb-1">No products match your criteria</h3>
              <p className="text-[11px] text-warm-500 max-w-sm mx-auto mb-4">
                Try loosening your category, brand, or price range filters to view more items.
              </p>
              <button
                onClick={clearFilters}
                className="px-4 py-2 bg-warm-900 text-white text-[11px] font-semibold rounded-md hover:bg-warm-800 transition-colors"
              >
                Clear All Filters
              </button>
            </div>
          } />
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      <Modal isOpen={showFilters} onClose={() => setShowFilters(false)} title="Filters" size="drawer" contentClassName="p-0">
        <FilterPanel {...filterProps} inDrawer />
      </Modal>
    </div>
  );
}
