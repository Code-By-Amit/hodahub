'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  Eye,
  Package,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import CustomSelect from '@/components/ui/CustomSelect';
import TrackerRecommendations from '@/components/storefront/TrackerRecommendations';
import { DEFAULT_TRACKER_SHOWCASE, TRACKER_COPY_PRESETS, mergeShowcaseProducts } from '@/lib/tracker-showcase';
import { formatCurrency } from '@/lib/utils';
import { trackerApi } from '@/lib/apiClient/tracker.api';
import { productsApi } from '@/lib/apiClient/products.api';
import { categoriesApi } from '@/lib/apiClient/categories.api';

const modeCards = [
  {
    value: 'hybrid',
    title: 'Manual + Automatic (Hybrid)',
    desc: 'Shows your handpicked watches first, then fills remaining spots automatically with trending items.',
  },
  {
    value: 'manual',
    title: 'Manual Selection Only',
    desc: 'Shows strictly the exact products you select and order below.',
  },
  {
    value: 'auto',
    title: 'Automatic Smart Picks',
    desc: 'Automatically picks bestsellers, top-ordered, or latest watches on every visit.',
  },
];

const strategyOptions = [
  { value: 'smart_mix', label: 'Smart Mix (Bestsellers + Popular + Variety)' },
  { value: 'best_sellers', label: 'Best Sellers Priority' },
  { value: 'most_ordered', label: 'Most Ordered Watches First' },
  { value: 'latest', label: 'Latest Arrivals First' },
  { value: 'random_top', label: 'Randomize From Top Watches' },
];

const maxItemsOptions = [
  { value: 4, label: '4 Products' },
  { value: 6, label: '6 Products' },
  { value: 8, label: '8 Products (Recommended)' },
  { value: 12, label: '12 Products' },
  { value: 16, label: '16 Products' },
];

export default function AdminTrackingPageShowcaseStudio() {
  const toast = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [needsMigration, setNeedsMigration] = useState(false);

  const [form, setForm] = useState({ ...DEFAULT_TRACKER_SHOWCASE });
  const [manualProducts, setManualProducts] = useState([]);
  const [autoPreviewProducts, setAutoPreviewProducts] = useState([]);
  const [categories, setCategories] = useState([]);

  // Catalog search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    Promise.all([
      trackerApi.getAdminShowcase({ cache: 'no-store' }),
      categoriesApi.getAdmin().catch(() => ({ categories: [] })),
    ])
      .then(([showcaseRes, catRes]) => {
        if (showcaseRes?.config) {
          setForm({
            ...DEFAULT_TRACKER_SHOWCASE,
            ...showcaseRes.config,
            categoryId: showcaseRes.config.categoryId || '',
          });
        }
        setManualProducts(showcaseRes?.manualProducts || []);
        setAutoPreviewProducts(showcaseRes?.autoProducts || showcaseRes?.previewProducts || []);
        setNeedsMigration(Boolean(showcaseRes?.needsMigration));
        setCategories(catRes?.categories || []);
      })
      .catch((err) => {
        toast.error(err?.message || 'Failed to load tracking showcase settings');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await productsApi.getAdmin({
          search: searchQuery.trim(),
          active: 'true',
          stock: 'in_stock',
          limit: 12,
        });
        setSearchResults(res?.products || []);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const categoryOptions = useMemo(() => {
    return [
      { value: '', label: 'All Store Categories (Any Watch / Product)' },
      ...categories.map((c) => ({ value: c.id, label: c.name })),
    ];
  }, [categories]);

  function addManualProduct(prod) {
    if (form.manualProductIds.includes(prod.id)) {
      toast.info(`${prod.name} is already selected`);
      return;
    }
    if (form.manualProductIds.length >= 24) {
      toast.error('You can pin up to 24 manual products.');
      return;
    }
    setForm((prev) => ({
      ...prev,
      manualProductIds: [...prev.manualProductIds, prod.id],
    }));
    setManualProducts((prev) => [...prev, prod]);
  }

  function removeManualProduct(productId) {
    setForm((prev) => ({
      ...prev,
      manualProductIds: prev.manualProductIds.filter((id) => id !== productId),
    }));
    setManualProducts((prev) => prev.filter((p) => p.id !== productId));
  }

  function moveManualProduct(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= manualProducts.length) return;

    const updatedProducts = [...manualProducts];
    const [moved] = updatedProducts.splice(index, 1);
    updatedProducts.splice(target, 0, moved);

    setManualProducts(updatedProducts);
    setForm((prev) => ({
      ...prev,
      manualProductIds: updatedProducts.map((p) => p.id),
    }));
  }

  function applyCopyPreset(preset) {
    setForm((prev) => ({
      ...prev,
      badgeText: preset.badgeText,
      heading: preset.heading,
      subheading: preset.subheading,
      ctaLabel: preset.ctaLabel,
      ctaUrl: preset.ctaUrl,
    }));
    toast.success(`Applied "${preset.label}" copy preset`);
  }

  async function handleSave(e) {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        categoryId: form.categoryId || null,
        maxItems: Number(form.maxItems || 8),
        manualProductIds: manualProducts.map((p) => p.id),
      };
      const updated = await trackerApi.updateAdminShowcase(payload);
      if (updated?.config) {
        setForm({
          ...DEFAULT_TRACKER_SHOWCASE,
          ...updated.config,
          categoryId: updated.config.categoryId || '',
        });
      }
      setManualProducts(updated?.manualProducts || []);
      setAutoPreviewProducts(updated?.autoProducts || updated?.previewProducts || []);
      setNeedsMigration(false);
      toast.success('Tracking page showcase updated cleanly!');
    } catch (err) {
      toast.error(err?.message || 'Failed to save tracking showcase settings');
    } finally {
      setSaving(false);
    }
  }

  const livePreviewProducts = useMemo(() => {
    const activeManual = manualProducts.filter(
      (p) => p.isActive !== false && !p.isOutOfStock && Number(p.stock) > 0
    );
    return mergeShowcaseProducts({
      mode: form.mode,
      maxItems: form.maxItems,
      manualProducts: activeManual,
      autoProducts: autoPreviewProducts,
    });
  }, [form.mode, form.maxItems, manualProducts, autoPreviewProducts]);

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto p-6 text-center">
        <div className="w-6 h-6 border-2 border-brand-600/30 border-t-brand-600 rounded-full animate-spin mx-auto mb-2" />
        <p className="text-[11px] text-warm-500">Loading Tracking Page Studio...</p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-warm-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-brand-600" />
            <span>Tracking Page Product Showcase</span>
          </h1>
          <p className="text-[11px] text-warm-500">
            Select watches & catchy headlines to attract customers below their live shipment tracker
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/track-order"
            target="_blank"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-warm-200 bg-white hover:bg-warm-50 text-warm-800 text-[11px] font-semibold rounded-md transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open Live Tracker</span>
          </Link>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-warm-900 hover:bg-warm-800 text-white text-[11px] font-bold rounded-md transition-colors shadow-xs disabled:opacity-60 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </div>
      </div>

      {needsMigration && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Database migration required before saving custom settings</p>
            <p className="mt-0.5 text-[11px]">
              Default smart watch recommendations are active on the storefront right now. Run{' '}
              <code className="px-1.5 py-0.5 bg-amber-100 rounded font-mono">
                node scripts/migrate-tracker-showcase.mjs --apply
              </code>{' '}
              or apply <code className="font-mono">drizzle/0005_tracker_showcase.sql</code> in Supabase to enable saving custom edits.
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left Settings Column */}
        <div className="lg:col-span-7 space-y-4">
          {/* 1. Enable & Mode */}
          <section className="bg-white border border-warm-200 rounded-lg p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between border-b border-warm-100 pb-2.5">
              <h2 className="text-[13px] font-bold text-warm-900">1. Showcase Mode</h2>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isEnabled}
                  onChange={(e) => setForm((prev) => ({ ...prev, isEnabled: e.target.checked }))}
                  className="w-4 h-4 accent-warm-900 rounded"
                />
                <span className="text-[11px] font-bold text-warm-800">Enable on Tracker Page</span>
              </label>
            </div>

            <div className="grid sm:grid-cols-3 gap-2.5">
              {modeCards.map((card) => {
                const selected = form.mode === card.value;
                return (
                  <button
                    key={card.value}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, mode: card.value }))}
                    className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                      selected
                        ? 'border-warm-900 bg-warm-900 text-white shadow-xs'
                        : 'border-warm-200 bg-white hover:border-warm-300 text-warm-800'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] font-bold">{card.title}</span>
                      {selected && <Check className="w-3.5 h-3.5 text-brand-400 shrink-0" />}
                    </div>
                    <p className={`text-[10px] leading-snug ${selected ? 'text-warm-300' : 'text-warm-500'}`}>
                      {card.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Catchy Promo Copy */}
          <section className="bg-white border border-warm-200 rounded-lg p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warm-100 pb-2.5">
              <h2 className="text-[13px] font-bold text-warm-900">2. Catchy Banner Text</h2>
              <div className="flex flex-wrap items-center gap-1.5">
                {TRACKER_COPY_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyCopyPreset(preset)}
                    className="px-2 py-1 rounded bg-brand-50 hover:bg-brand-100 text-brand-800 text-[10px] font-semibold border border-brand-200 transition-colors cursor-pointer"
                  >
                    + {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">Top Badge Text</label>
                <input
                  type="text"
                  required
                  value={form.badgeText}
                  onChange={(e) => setForm((prev) => ({ ...prev, badgeText: e.target.value }))}
                  className="w-full px-3 py-1.5 border border-warm-200 rounded-md text-xs text-warm-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">Products Count</label>
                <CustomSelect
                  options={maxItemsOptions}
                  value={form.maxItems}
                  onChange={(val) => setForm((prev) => ({ ...prev, maxItems: Number(val) }))}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                  Main Catchy Headline *
                </label>
                <input
                  type="text"
                  required
                  value={form.heading}
                  onChange={(e) => setForm((prev) => ({ ...prev, heading: e.target.value }))}
                  className="w-full px-3 py-1.5 border border-warm-200 rounded-md text-xs text-warm-900 font-semibold"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                  Subheadline / Attraction Message
                </label>
                <textarea
                  rows={2}
                  value={form.subheading}
                  onChange={(e) => setForm((prev) => ({ ...prev, subheading: e.target.value }))}
                  className="w-full px-3 py-1.5 border border-warm-200 rounded-md text-xs text-warm-900 resize-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">Button Label</label>
                <input
                  type="text"
                  value={form.ctaLabel}
                  onChange={(e) => setForm((prev) => ({ ...prev, ctaLabel: e.target.value }))}
                  className="w-full px-3 py-1.5 border border-warm-200 rounded-md text-xs text-warm-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">Button Destination URL</label>
                <input
                  type="text"
                  value={form.ctaUrl}
                  onChange={(e) => setForm((prev) => ({ ...prev, ctaUrl: e.target.value }))}
                  placeholder="/products"
                  className="w-full px-3 py-1.5 border border-warm-200 rounded-md text-xs font-mono text-warm-900"
                />
              </div>
            </div>
          </section>

          {/* 3. Automatic Algorithm Options */}
          {form.mode !== 'manual' && (
            <section className="bg-white border border-warm-200 rounded-lg p-4 shadow-xs space-y-3">
              <h2 className="text-[13px] font-bold text-warm-900 border-b border-warm-100 pb-2">
                3. Automatic Recommendation Algorithm
              </h2>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                    Auto Selection Priority
                  </label>
                  <CustomSelect
                    options={strategyOptions}
                    value={form.autoStrategy}
                    onChange={(val) => setForm((prev) => ({ ...prev, autoStrategy: val }))}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                    Category Focus (Optional)
                  </label>
                  <CustomSelect
                    options={categoryOptions}
                    value={form.categoryId || ''}
                    onChange={(val) => setForm((prev) => ({ ...prev, categoryId: val }))}
                  />
                </div>
              </div>
            </section>
          )}

          {/* 4. Manual Watch / Product Picker */}
          {form.mode !== 'auto' && (
            <section className="bg-white border border-warm-200 rounded-lg p-4 shadow-xs space-y-3.5">
              <div className="flex items-center justify-between border-b border-warm-100 pb-2">
                <h2 className="text-[13px] font-bold text-warm-900">
                  {form.mode === 'hybrid' ? '4.' : '3.'} Pick & Order Specific Watches / Products
                </h2>
                <span className="text-[10px] font-bold text-warm-500">
                  {manualProducts.length} / 24 selected
                </span>
              </div>

              {/* Search Catalog */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-warm-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search watches or products by name..."
                  className="w-full pl-9 pr-3 py-2 border border-warm-200 rounded-md text-xs outline-none focus:border-brand-500"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                {searching ? (
                  <p className="col-span-2 text-center text-[11px] text-warm-400 py-3">Searching catalog...</p>
                ) : searchResults.length === 0 ? (
                  <p className="col-span-2 text-center text-[11px] text-warm-400 py-3">No matching in-stock products found.</p>
                ) : (
                  searchResults.map((p) => {
                    const alreadyAdded = form.manualProductIds.includes(p.id);
                    const effPrice = Number(p.discountPrice || p.price || 0);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => addManualProduct(p)}
                        className={`flex items-center gap-2.5 p-2 rounded-md border text-left transition-colors ${
                          alreadyAdded
                            ? 'bg-emerald-50/70 border-emerald-200 opacity-75 cursor-default'
                            : 'bg-white border-warm-200 hover:border-brand-500 hover:bg-brand-50/30 cursor-pointer'
                        }`}
                      >
                        <div className="w-9 h-9 rounded bg-warm-100 overflow-hidden shrink-0 flex items-center justify-center">
                          {p.images?.[0] ? (
                            <img src={p.images[0]} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Package className="w-4 h-4 text-warm-400" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] font-semibold text-warm-900 truncate">{p.name}</p>
                          <p className="text-[10px] text-warm-600 font-bold">{formatCurrency(effPrice)}</p>
                        </div>
                        {alreadyAdded ? (
                          <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        ) : (
                          <Plus className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {/* Selected Ordered List */}
              {manualProducts.length > 0 && (
                <div className="border-t border-warm-100 pt-3 space-y-2">
                  <p className="text-[10px] font-bold text-warm-600 uppercase">
                    Selected Priority Order (Shown First)
                  </p>
                  {manualProducts.map((p, idx) => {
                    const unavailable = p.isActive === false || p.isOutOfStock || Number(p.stock) <= 0;
                    return (
                      <div
                        key={p.id}
                        className="flex items-center gap-2.5 p-2 rounded-md bg-warm-50 border border-warm-200"
                      >
                        <span className="w-5 text-center font-mono text-[10px] font-bold text-warm-500">
                          #{idx + 1}
                        </span>
                        <div className="w-8 h-8 rounded bg-warm-100 overflow-hidden shrink-0 flex items-center justify-center">
                          {p.images?.[0] ? (
                            <img src={p.images[0]} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Package className="w-3.5 h-3.5 text-warm-400" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] font-semibold text-warm-900 truncate">{p.name}</p>
                          <div className="flex items-center gap-2 text-[10px]">
                            <span className="font-bold text-warm-700">
                              {formatCurrency(p.discountPrice || p.price)}
                            </span>
                            {unavailable && (
                              <span className="px-1.5 py-0.2 bg-amber-100 text-amber-800 rounded text-[9px] font-bold">
                                Hidden while Out of Stock
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveManualProduct(idx, -1)}
                            className="p-1 text-warm-500 hover:text-warm-900 disabled:opacity-30 cursor-pointer"
                            title="Move up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === manualProducts.length - 1}
                            onClick={() => moveManualProduct(idx, 1)}
                            className="p-1 text-warm-500 hover:text-warm-900 disabled:opacity-30 cursor-pointer"
                            title="Move down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeManualProduct(p.id)}
                            className="p-1 text-warm-400 hover:text-red-600 cursor-pointer"
                            title="Remove"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right Live Preview Column */}
        <div className="lg:col-span-5 bg-white border border-warm-200 rounded-lg p-4 shadow-xs space-y-3 lg:sticky lg:top-4">
          <div className="flex items-center justify-between border-b border-warm-100 pb-2">
            <h2 className="text-[13px] font-bold text-warm-900 flex items-center gap-1.5">
              <Eye className="w-4 h-4 text-brand-600" />
              Live Customer View Preview
            </h2>
            <span className="text-[10px] font-semibold text-warm-500">
              {livePreviewProducts.length} items shown
            </span>
          </div>

          {!form.isEnabled ? (
            <p className="text-xs text-warm-500 py-8 text-center">
              Showcase is currently disabled on the tracking page.
            </p>
          ) : (
            <div className="max-h-[75vh] overflow-y-auto pr-1">
              <TrackerRecommendations
                isPreview
                initialConfig={form}
                initialProducts={livePreviewProducts}
              />
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
