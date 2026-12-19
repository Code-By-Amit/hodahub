'use client';

import { useId, useState } from 'react';
import { ChevronDown, Search, SlidersHorizontal, Star, X } from 'lucide-react';
import { validatePriceRange } from '@/lib/catalog-filters';
import CustomSelect from '@/components/ui/CustomSelect';

const priceRanges = [
  { label: 'Under ₹2,000', min: '', max: '2000' },
  { label: '₹2,000 – 3,000', min: '2000', max: '3000' },
  { label: '₹3,000 – 5,000', min: '3000', max: '5000' },
  { label: '₹5,000+', min: '5000', max: '' },
];

export function CatalogFilterToolbar({ sort, sortOptions, onSort, onOpenFilters, hasFilters }) {
  return (
    <div className="flex w-full items-center gap-2 sm:w-auto">
      <button type="button" onClick={onOpenFilters}
        className="flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-warm-200 bg-white px-3 text-xs font-semibold text-warm-800 hover:bg-warm-50 focus-visible:ring-2 focus-visible:ring-brand-500/30 sm:flex-none lg:hidden">
        <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
        Filters
        {hasFilters && <span className="h-2 w-2 rounded-full bg-brand-600" aria-label="Filters applied" />}
      </button>
      <div className="min-w-0 flex-[1.5] sm:w-48 sm:flex-none">
        <CustomSelect options={sortOptions} value={sort} onChange={onSort} aria-label="Sort products" />
      </div>
    </div>
  );
}

export function AppliedFilterChips({ currentCategory, currentBrand, categories = [], brands = [],
  minPrice, maxPrice, minRating, onApplyFilters, onClear, scopeCategory = '', hideCategorySection, hideBrandSection }) {
  const brandSlugs = [...new Set((currentBrand || '').split(',').map((value) => value.trim()).filter(Boolean))];
  const chips = [];
  if (!hideCategorySection && currentCategory && currentCategory !== scopeCategory) {
    chips.push({ key: 'category', label: categories.find((category) => category.slug === currentCategory)?.name || currentCategory, updates: { category: '' } });
  }
  if (!hideBrandSection) {
    for (const slug of brandSlugs) {
      const label = brands.find((brand) => (brand.slug || brand.name) === slug)?.name || slug;
      chips.push({ key: 'brand-' + slug, label, updates: { brand: brandSlugs.filter((value) => value !== slug).join(',') } });
    }
  }
  if (minPrice || maxPrice) {
    const formatPrice = (value) => '₹' + Number(value).toLocaleString('en-IN');
    const label = minPrice && maxPrice ? `${formatPrice(minPrice)} – ${formatPrice(maxPrice)}` : minPrice ? `${formatPrice(minPrice)}+` : `Up to ${formatPrice(maxPrice)}`;
    chips.push({ key: 'price', label, updates: { minPrice: '', maxPrice: '' } });
  }
  if (minRating) chips.push({ key: 'rating', label: `${minRating}★ & above`, updates: { minRating: '' } });
  if (!chips.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Applied filters">
      {chips.map(({ key, label, updates }) => (
        <button key={key} type="button" aria-label={`Remove ${label} filter`} onClick={() => onApplyFilters(updates)}
          className="inline-flex min-h-9 items-center gap-2 rounded-full border border-warm-200 bg-warm-50 px-3 text-xs font-medium text-warm-800 hover:border-warm-400 hover:bg-white focus-visible:ring-2 focus-visible:ring-brand-500/30">
          {label}<X aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      ))}
      <button type="button" onClick={onClear} className="min-h-9 px-2 text-xs font-semibold text-brand-700 hover:underline">Clear all</button>
    </div>
  );
}

export default function FilterPanel(props) {
  const key = [props.currentCategory, props.currentBrand, props.minPrice, props.maxPrice, props.minRating].join('|');
  return <FilterContents key={key} {...props} />;
}

function FilterContents({
  categories = [], brands = [], currentCategory = '', currentBrand = '', minPrice = '', maxPrice = '', minRating = '',
  onApplyFilters, onApplied, onClear, hasFilters = false, hideBrandSection = false, hideCategorySection = false,
  showRating = false, scopeCategory = '', inDrawer = false,
}) {
  const [draft, setDraft] = useState({ category: currentCategory, brand: currentBrand, minPrice, maxPrice, minRating });
  const [error, setError] = useState('');
  const selectedBrands = [...new Set(draft.brand.split(',').map((value) => value.trim()).filter(Boolean))];
  const selectedCount = Number(Boolean(!hideCategorySection && draft.category !== scopeCategory)) +
    (hideBrandSection ? 0 : selectedBrands.length) + Number(Boolean(draft.minPrice || draft.maxPrice)) + Number(Boolean(draft.minRating));
  const categoryChoices = [
    { value: '', label: 'All categories' },
    ...categories.map((category) => ({ value: category.slug, label: category.name })),
  ];
  const brandChoices = brands.map((brand) => typeof brand === 'string'
    ? { value: brand, label: brand }
    : { value: brand.slug || brand.name, label: brand.name, count: brand.productCount });

  const update = (changes) => {
    setDraft((previous) => ({ ...previous, ...changes }));
    setError('');
  };

  const apply = (event) => {
    event.preventDefault();
    const priceError = validatePriceRange(draft.minPrice, draft.maxPrice);
    if (priceError) { setError(priceError); return; }
    const changes = { minPrice: draft.minPrice, maxPrice: draft.maxPrice };
    if (!hideCategorySection) changes.category = draft.category;
    if (!hideBrandSection) changes.brand = draft.brand;
    if (showRating) changes.minRating = draft.minRating;
    onApplyFilters?.(changes);
    onApplied?.();
  };

  const reset = () => {
    update({ category: scopeCategory, brand: '', minPrice: '', maxPrice: '', minRating: '' });
    onClear?.();
    onApplied?.();
  };

  return (
    <form onSubmit={apply} className="flex min-h-0 flex-col bg-white text-sm">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-warm-100 bg-white px-4 py-3.5">
        <div className="flex items-center gap-2 font-semibold text-warm-900">
          {inDrawer ? <span className="text-xs font-medium">{selectedCount} selected</span> : <>
            <SlidersHorizontal aria-hidden="true" className="h-4 w-4 shrink-0" />
            Filters
            {selectedCount > 0 && <span className="rounded-full bg-warm-100 px-2 py-0.5 text-xs text-warm-800">{selectedCount}</span>}
          </>}
        </div>
        <button type="button" onClick={reset} disabled={!hasFilters && selectedCount === 0}
          className="min-h-9 text-xs font-semibold text-brand-700 hover:underline disabled:text-warm-400 disabled:no-underline">Clear all</button>
      </div>

      <div className="px-4">
        {!hideCategorySection && categories.length > 0 && (
          <FilterSection title="Category">
            <ChoiceList choices={categoryChoices} selected={[draft.category]} label="categories" onChange={(value) => update({ category: value })} />
          </FilterSection>
        )}
        {!hideBrandSection && brands.length > 0 && (
          <FilterSection title="Brand" selectedCount={selectedBrands.length}>
            <ChoiceList choices={brandChoices} selected={selectedBrands} multiple label="brands" onChange={(value) => {
              update({ brand: (selectedBrands.includes(value) ? selectedBrands.filter((item) => item !== value) : [...selectedBrands, value]).join(',') });
            }} />
          </FilterSection>
        )}
        <FilterSection title="Price range">
          <div className="grid grid-cols-2 gap-1.5">
            {priceRanges.map((range) => {
              const active = draft.minPrice === range.min && draft.maxPrice === range.max;
              return <button key={range.label} type="button" aria-pressed={active}
                onClick={() => update({ minPrice: active ? '' : range.min, maxPrice: active ? '' : range.max })}
                className={'min-h-10 rounded-lg border px-1.5 py-2 text-[11px] font-medium leading-4 transition-colors ' +
                  (active ? 'border-warm-900 bg-warm-900 text-white' : 'border-warm-200 bg-white text-warm-700 hover:border-warm-400')}>{range.label}</button>;
            })}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[['minPrice', 'Minimum'], ['maxPrice', 'Maximum']].map(([key, label]) => (
              <label key={key} className="min-w-0 text-[11px] font-medium text-warm-600">
                {label}
                <div className="relative mt-1">
                  <span aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-warm-500">₹</span>
                  <input type="number" inputMode="decimal" min="0" step="0.01" aria-label={label + ' price'}
                    aria-invalid={Boolean(error)} value={draft[key]} onChange={(event) => update({ [key]: event.target.value })}
                    placeholder={key === 'minPrice' ? '0' : 'Any'}
                    className="h-11 w-full min-w-0 rounded-lg border border-warm-200 bg-white pl-6 pr-1.5 text-xs text-warm-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15" />
                </div>
              </label>
            ))}
          </div>
          {error && <p role="alert" className="mt-2 text-xs leading-5 text-red-600">{error}</p>}
        </FilterSection>
        {showRating && (
          <FilterSection title="Customer rating">
            <div className="grid grid-cols-2 gap-2">
              {['', '4', '3', '2'].map((rating) => (
                <button key={rating} type="button" aria-pressed={draft.minRating === rating} onClick={() => update({ minRating: rating })}
                  className={'flex min-h-10 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-medium ' +
                    (draft.minRating === rating ? 'border-warm-900 bg-warm-900 text-white' : 'border-warm-200 text-warm-700 hover:bg-warm-50')}>
                  {rating ? <><Star aria-hidden="true" className="h-3 w-3 fill-amber-400 text-amber-400" />{rating} &amp; up</> : 'Any'}
                </button>
              ))}
            </div>
          </FilterSection>
        )}
      </div>
      <div className="sticky bottom-0 z-10 border-t border-warm-100 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button type="submit" className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-warm-900 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-warm-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">
          Apply filters{selectedCount > 0 ? ' (' + selectedCount + ')' : ''}
        </button>
      </div>
    </form>
  );
}

function FilterSection({ title, selectedCount, children }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="border-b border-warm-100 py-3 last:border-b-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex min-h-9 w-full items-center justify-between gap-2 text-xs font-semibold text-warm-900">
        <span>{title}{selectedCount > 0 && <span className="ml-1.5 font-normal text-warm-500">({selectedCount})</span>}</span>
        <ChevronDown className={'h-4 w-4 text-warm-500 transition-transform ' + (open ? 'rotate-180' : '')} />
      </button>
      {open && <div className="mt-1.5">{children}</div>}
    </section>
  );
}

function ChoiceList({ choices, selected, label, multiple = false, onChange }) {
  const group = useId();
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(false);
  const term = search.trim().toLowerCase();
  const uniqueChoices = [...new Map(choices.map((choice) => [choice.value, choice])).values()];
  const matches = uniqueChoices.filter((choice) => choice.label.toLowerCase().includes(term));
  const selectedSet = new Set(selected);
  // Keep selected entries visible when the option list is collapsed.
  const visible = expanded || term ? matches : matches.filter((choice, index) => index < 6 || selectedSet.has(choice.value));

  return (
    <div>
      {uniqueChoices.length > 6 && (
        <div className="relative mb-2">
          <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-warm-400" />
          <input type="search" aria-label={'Search ' + label} placeholder={'Search ' + label} value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-10 w-full rounded-lg border border-warm-200 bg-warm-50 pl-9 pr-7 text-xs outline-none focus:border-brand-500" />
          {search && <button type="button" onClick={() => setSearch('')} aria-label={'Clear ' + label + ' search'}
            className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-warm-500 hover:bg-warm-100"><X className="h-3.5 w-3.5" /></button>}
        </div>
      )}
      <div className="space-y-0.5">
        {visible.map((choice) => {
          const checked = selectedSet.has(choice.value);
          return (
            <label key={choice.value} className={'flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs leading-4 transition-colors ' +
              (checked ? 'bg-warm-100 font-semibold text-warm-900' : 'text-warm-700 hover:bg-warm-50')}>
              <input name={group} type={multiple ? 'checkbox' : 'radio'} aria-label={choice.label} checked={checked} onChange={() => onChange(choice.value)}
                className="h-4 w-4 shrink-0 accent-warm-900" />
              <span className="min-w-0 flex-1 break-words">{choice.label}</span>
              {Number.isFinite(choice.count) && <span className="text-[10px] font-normal tabular-nums text-warm-500">{choice.count.toLocaleString('en-IN')}</span>}
            </label>
          );
        })}
        {visible.length === 0 && <p className="py-3 text-center text-xs text-warm-500">No matching {label}</p>}
      </div>
      {!term && uniqueChoices.length > 6 && (
        <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}
          className="mt-1.5 flex min-h-9 w-full items-center justify-center gap-1 text-xs font-semibold text-brand-700 hover:underline">
          {expanded ? 'Show fewer' : `Show all ${uniqueChoices.length} ${label}`} <ChevronDown className={'h-3.5 w-3.5 ' + (expanded ? 'rotate-180' : '')} />
        </button>
      )}
    </div>
  );
}
