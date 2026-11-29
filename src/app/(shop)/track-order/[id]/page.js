'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { FiPackage, FiTruck } from 'react-icons/fi';

export default function SharedTrackingPage() {
  const { id } = useParams();
  const [tracking, setTracking] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const code = new URL(window.location.href).searchParams.get('accessCode');
    async function refresh() {
      if (!code) { if (active) { setError('This tracking link is invalid. Please contact the store.'); setLoading(false); } return; }
      try {
        const response = await fetch(`/api/tracking/${encodeURIComponent(id)}?accessCode=${encodeURIComponent(code)}`, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
        const data = await response.json();
        if (!response.ok) throw new Error(response.status === 404 ? 'This tracking link is invalid. Please contact the store.' : data.error || 'Tracking is temporarily unavailable.');
        if (active) { setTracking(data); setError(''); }
      } catch (err) {
        if (active) setError(err.message || 'Tracking is temporarily unavailable.');
      } finally {
        if (active) setLoading(false);
      }
    }
    refresh();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 120000);
    return () => { active = false; clearInterval(timer); };
  }, [id]);

  return <div className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
    <h1 className="text-xl font-bold text-warm-900">Track your order</h1>
    <p className="mt-1 text-xs text-warm-500">Order #{String(id).slice(0, 8)}</p>
    {loading && <p role="status" className="mt-6 text-sm text-warm-600">Loading tracking details...</p>}
    {error && <p role="alert" className="mt-6 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
    {tracking && <section className="mt-6 rounded-lg border border-warm-200 bg-white p-4 sm:p-5">
      <div className="flex items-start gap-3"><FiPackage className="mt-0.5 h-5 w-5 text-brand-600" /><div><h2 className="text-sm font-bold text-warm-900">Order status</h2><p className="mt-1 text-sm capitalize text-warm-700">{tracking.orderStatus}</p></div></div>
      {tracking.awbNumber ? <div className="mt-5 border-t border-warm-100 pt-4">
        <div className="flex items-start gap-3"><FiTruck className="mt-0.5 h-5 w-5 text-brand-600" /><div><h2 className="text-sm font-bold text-warm-900">Delhivery tracking</h2><p className="mt-1 break-all text-xs text-warm-500">AWB: {tracking.awbNumber}</p><p className="mt-2 text-sm text-warm-700">{tracking.courierStatus || 'Awaiting courier update'}</p></div></div>
        {tracking.unavailable && <p className="mt-3 text-xs text-warm-500">Live courier updates are temporarily unavailable. Please try again later.</p>}
        {tracking.events?.length > 0 && <ol className="mt-4 space-y-3 border-l border-warm-200 pl-4">{tracking.events.map((event, index) => <li key={`${event.eventTimestamp}-${index}`} className="text-xs text-warm-600"><p className="font-semibold text-warm-900">{event.status}</p>{event.location && <p className="mt-1">{event.location}</p>}{event.eventTimestamp && !Number.isNaN(Date.parse(event.eventTimestamp)) && <p className="mt-1 text-warm-400">{new Date(event.eventTimestamp).toLocaleString('en-IN')}</p>}</li>)}</ol>}
      </div> : <p className="mt-4 border-t border-warm-100 pt-4 text-sm text-warm-600">Tracking details will appear here when available.</p>}
    </section>}
    <p className="mt-5 text-xs text-warm-500">Need help? <Link href="/contact" className="text-brand-600 underline">Contact us</Link>.</p>
  </div>;
}
