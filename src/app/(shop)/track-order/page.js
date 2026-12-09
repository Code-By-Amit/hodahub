'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FiRefreshCw, FiSearch, FiTruck } from 'react-icons/fi';
import ShipmentTimeline from '@/components/storefront/ShipmentTimeline';
import TrackerRecommendations from '@/components/storefront/TrackerRecommendations';

function parseTrackingInput(rawValue, origin) {
  const value = String(rawValue || '').trim();
  if (!value) return null;

  // 1. Check if pasted private order/tracking URL
  if (/^https?:\/\//i.test(value) || value.startsWith('/')) {
    try {
      const url = new URL(value, origin);
      if (url.origin === origin) {
        if (
          /^\/(?:orders|track-order)\/[0-9a-f-]{36}$/i.test(url.pathname) &&
          url.searchParams.get('accessCode')
        ) {
          return {
            type: 'private_link',
            destination: `${url.pathname}?accessCode=${encodeURIComponent(url.searchParams.get('accessCode'))}`,
          };
        }
        const awbFromUrl = url.searchParams.get('awb')?.trim();
        if (awbFromUrl && /^[a-zA-Z0-9-]{5,100}$/.test(awbFromUrl)) {
          return { type: 'awb', awb: awbFromUrl };
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  // 2. Direct AWB / Waybill number (e.g. 64872710000092)
  if (/^[a-zA-Z0-9-]{5,100}$/.test(value)) {
    return { type: 'awb', awb: value };
  }

  return null;
}

function TrackOrderContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const awbParam = (searchParams.get('awb') || '').trim();

  const [inputValue, setInputValue] = useState(awbParam);
  const [error, setError] = useState('');
  const [tracking, setTracking] = useState(null);
  const [loading, setLoading] = useState(Boolean(awbParam));

  const fetchAwbTracking = useCallback(async (awb) => {
    if (!awb) return;
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/tracking/awb?awb=${encodeURIComponent(awb)}`, {
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      const data = await response.json();
      if (!response.ok) {
        setTracking(null);
        setError(data?.error || 'Unable to track this AWB number right now.');
      } else {
        setTracking(data);
        setError('');
      }
    } catch {
      setTracking(null);
      setError('Tracking is temporarily unavailable. Please try again in a moment.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (awbParam) {
      setInputValue(awbParam);
      fetchAwbTracking(awbParam);
    } else {
      setTracking(null);
      setLoading(false);
    }
  }, [awbParam, fetchAwbTracking]);

  function handleSubmit(event) {
    event.preventDefault();
    const parsed = parseTrackingInput(inputValue, window.location.origin);

    if (!parsed) {
      setTracking(null);
      setError('Enter a valid Delhivery AWB number (e.g. 64872710000092) or paste the private HodaHub tracking link shared with you.');
      return;
    }

    setError('');
    if (parsed.type === 'private_link') {
      router.push(parsed.destination);
      return;
    }

    const nextUrl = `/track-order?awb=${encodeURIComponent(parsed.awb)}`;
    if (parsed.awb === awbParam) {
      fetchAwbTracking(parsed.awb);
    } else {
      router.push(nextUrl);
    }
  }

  return (
    <div>
      <div className="max-w-xl mx-auto px-4 pt-10 pb-8">
        <h1 className="text-2xl font-bold text-warm-900">Track your order</h1>
        <p className="mt-2 text-sm text-warm-600">
          Enter your Delhivery AWB number or paste the private HodaHub tracking link shared by our team to view live updates.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          <label htmlFor="tracking-link" className="block text-sm font-semibold text-warm-900">
            AWB Number or Tracking Link
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="tracking-link"
              value={inputValue}
              onChange={(event) => {
                setInputValue(event.target.value);
                setError('');
              }}
              required
              className="flex-1 rounded-lg border border-warm-200 bg-white px-3.5 py-2.5 text-sm text-warm-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-500/15"
              placeholder="e.g. 64872710000092 or HodaHub tracking link"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-warm-900 hover:bg-warm-800 px-5 py-2.5 text-sm font-bold text-white transition-colors disabled:opacity-60 cursor-pointer shrink-0"
            >
              <FiSearch className="w-4 h-4" />
              <span>{loading ? 'Tracking...' : 'Track order'}</span>
            </button>
          </div>
          {error && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
        </form>

        {/* Live AWB Tracking Result Card */}
        {loading && (
          <div role="status" className="mt-6 rounded-xl border border-warm-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium text-warm-600">
              <div className="w-4 h-4 border-2 border-brand-500/30 border-t-brand-500 rounded-full animate-spin" />
              <span>Fetching live Delhivery shipment updates...</span>
            </div>
            <div className="h-24 rounded-lg bg-warm-50 animate-pulse" />
          </div>
        )}

        {!loading && tracking && (
          <section
            aria-label="Live shipment tracking details"
            className="mt-6 rounded-xl border border-warm-200 bg-white p-4 sm:p-5 shadow-xs"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-warm-100 pb-4">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                  <FiTruck className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-warm-900">Shipment tracking</h2>
                  <p className="mt-0.5 break-all font-mono text-xs text-warm-500">
                    AWB: {tracking.awbNumber}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fetchAwbTracking(tracking.awbNumber)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-warm-200 bg-warm-50 hover:bg-warm-100 px-3 py-1.5 text-xs font-semibold text-warm-700 transition-colors cursor-pointer"
              >
                <FiRefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
            </div>

            <div className="mt-4">
              <ShipmentTimeline tracking={tracking} orderStatus={tracking.orderStatus} />
            </div>
          </section>
        )}

        <p className="mt-5 text-sm text-warm-600">
          Have an account?{' '}
          <Link href="/orders" className="font-medium text-warm-900 underline hover:text-brand-600">
            View your orders
          </Link>
          .
        </p>
      </div>

      {/* Recommendations Showcase Below Tracking */}
      <div className="border-t border-warm-200/80 bg-warm-50/40">
        <TrackerRecommendations />
      </div>
    </div>
  );
}

export default function TrackOrderPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-xl mx-auto px-4 py-12">
          <div className="h-8 w-48 bg-warm-100 rounded animate-pulse mb-4" />
          <div className="h-12 w-full bg-warm-100 rounded animate-pulse" />
        </div>
      }
    >
      <TrackOrderContent />
    </Suspense>
  );
}
