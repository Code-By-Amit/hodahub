'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Sparkles } from 'lucide-react';
import ProductCard from '@/components/ui/ProductCard';
import { trackerApi } from '@/lib/apiClient/tracker.api';

export default function TrackerRecommendations({
  initialConfig = null,
  initialProducts = null,
  isPreview = false,
}) {
  const [config, setConfig] = useState(initialConfig);
  const [products, setProducts] = useState(initialProducts || []);
  const [loading, setLoading] = useState(!initialConfig && !isPreview);

  useEffect(() => {
    if (isPreview) {
      setConfig(initialConfig);
      setProducts(initialProducts || []);
      setLoading(false);
      return;
    }

    let active = true;
    trackerApi
      .getRecommendations({ cache: 'no-store' })
      .then((data) => {
        if (!active) return;
        setConfig(data?.config || null);
        setProducts(Array.isArray(data?.products) ? data.products : []);
      })
      .catch(() => {
        if (active) setProducts([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isPreview, initialConfig, initialProducts]);

  if (loading) {
    return (
      <section className="max-w-6xl mx-auto px-4 pt-8 pb-12">
        <div className="h-28 rounded-2xl bg-warm-100 animate-pulse mb-6" />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="aspect-[4/5] rounded-xl bg-warm-100 animate-pulse" />
          ))}
        </div>
      </section>
    );
  }

  if (!config?.isEnabled || products.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="tracker-recommendations-heading"
      className={isPreview ? '' : 'max-w-6xl mx-auto px-4 pt-8 pb-12'}
    >
      {/* Promo Attention Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-warm-900 via-warm-900 to-warm-800 px-5 py-6 sm:px-7 sm:py-7 text-white shadow-lg border border-warm-800 mb-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-brand-500/20 blur-2xl"
        />
        <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            {config.badgeText && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-500/20 border border-brand-400/30 text-brand-300 text-[10px] font-bold tracking-wider uppercase">
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>{config.badgeText}</span>
              </span>
            )}
            <h2
              id="tracker-recommendations-heading"
              className="text-lg sm:text-2xl font-extrabold tracking-tight text-white"
            >
              {config.heading}
            </h2>
            {config.subheading && (
              <p className="text-xs sm:text-sm text-warm-300 leading-relaxed">
                {config.subheading}
              </p>
            )}
          </div>

          {config.ctaLabel && (
            <Link
              href={config.ctaUrl || '/products'}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-500 hover:bg-brand-600 px-5 py-3 text-xs sm:text-sm font-bold text-white shadow-md transition-all hover:scale-[1.02]"
            >
              <span>{config.ctaLabel}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      </div>

      {/* Product Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
        {products.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>

      {config.ctaLabel && (
        <div className="mt-6 text-center">
          <Link
            href={config.ctaUrl || '/products'}
            className="inline-flex items-center gap-2 rounded-lg border border-warm-300 bg-white hover:bg-warm-50 px-5 py-2.5 text-xs font-bold text-warm-900 shadow-xs transition-colors"
          >
            <span>{config.ctaLabel}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}
    </section>
  );
}
