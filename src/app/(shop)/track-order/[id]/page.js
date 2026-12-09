'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { FiPackage, FiRefreshCw, FiTruck } from 'react-icons/fi';
import ShipmentTimeline from '@/components/storefront/ShipmentTimeline';
import TrackerRecommendations from '@/components/storefront/TrackerRecommendations';

export default function SharedTrackingPage() {
  const { id } = useParams();
  const [tracking, setTracking] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchTracking = useCallback(async (isManualRefresh = false) => {
    const code = typeof window !== 'undefined' ? new URL(window.location.href).searchParams.get('accessCode') : null;
    if (!code) {
      setError('This tracking link is invalid. Please contact the store.');
      setLoading(false);
      setRefreshing(false);
      return;
    }

    if (isManualRefresh) setRefreshing(true);

    try {
      const response = await fetch(`/api/tracking/${encodeURIComponent(id)}?accessCode=${encodeURIComponent(code)}`, {
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          response.status === 404
            ? 'This tracking link is invalid. Please contact the store.'
            : data.error || 'Tracking is temporarily unavailable.'
        );
      }
      setTracking(data);
      setError('');
    } catch (err) {
      setError(err.message || 'Tracking is temporarily unavailable.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await fetchTracking(false);
    };
    run();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') fetchTracking(false);
    }, 120000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [fetchTracking]);

  return (
    <div>
      <div className="mx-auto max-w-2xl px-4 py-8 sm:py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-warm-900">Track your order</h1>
            <p className="mt-1 font-mono text-xs text-warm-500">Order #{String(id).slice(0, 8)}</p>
          </div>
          {tracking && (
            <button
              type="button"
              onClick={() => fetchTracking(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-warm-200 bg-white hover:bg-warm-50 px-3 py-1.5 text-xs font-semibold text-warm-700 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <FiRefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh updates'}</span>
            </button>
          )}
        </div>

        {loading && <p role="status" className="mt-6 text-sm text-warm-600">Loading tracking details...</p>}
        {error && <p role="alert" className="mt-6 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}

        {tracking && (
          <section className="mt-6 rounded-xl border border-warm-200 bg-white p-4 sm:p-5 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                <FiPackage className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-warm-900">Order status</h2>
                <p className="mt-1 text-sm capitalize font-semibold text-warm-700">{tracking.orderStatus}</p>
              </div>
            </div>

            {tracking.awbNumber ? (
              <div className="mt-5 border-t border-warm-100 pt-4">
                <div className="mb-4 flex items-start gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                    <FiTruck className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-warm-900">Shipment tracking</h2>
                    <p className="mt-1 break-all font-mono text-xs text-warm-500">AWB: {tracking.awbNumber}</p>
                  </div>
                </div>
                <ShipmentTimeline tracking={tracking} orderStatus={tracking.orderStatus} />
              </div>
            ) : (
              <p className="mt-4 border-t border-warm-100 pt-4 text-sm text-warm-600">
                Tracking details will appear here as soon as the parcel is dispatched.
              </p>
            )}
          </section>
        )}

        <p className="mt-5 text-xs text-warm-500">
          Need help?{' '}
          <Link href="/contact" className="text-brand-600 font-medium underline">
            Contact us
          </Link>{' '}
          or{' '}
          <Link href="/track-order" className="text-warm-700 underline hover:text-brand-600">
            track another AWB number
          </Link>
          .
        </p>
      </div>

      {/* Curated Product Showcase Below Tracking */}
      <div className="border-t border-warm-200/80 bg-warm-50/40">
        <TrackerRecommendations />
      </div>
    </div>
  );
}
