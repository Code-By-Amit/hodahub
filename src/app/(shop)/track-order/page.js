'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function TrackOrderPage() {
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const router = useRouter();

  function handleSubmit(event) {
    event.preventDefault();
    try {
      const url = new URL(link.trim(), window.location.origin);
      if (url.origin !== window.location.origin || !/^\/(?:orders|track-order)\/[0-9a-f-]{36}$/i.test(url.pathname) || !url.searchParams.get('accessCode')) throw new Error('invalid');
      router.push(`${url.pathname}?accessCode=${encodeURIComponent(url.searchParams.get('accessCode'))}`);
    } catch {
      setError('Enter the private HodaHub tracking link shared with you.');
    }
  }

  return <main className="max-w-xl mx-auto px-4 py-12">
    <h1 className="text-2xl font-bold text-warm-900">Track your order</h1>
    <p className="mt-2 text-sm text-warm-600">Paste the private HodaHub tracking link shared by our team to view your order and Delhivery updates.</p>
    <form onSubmit={handleSubmit} className="mt-5 space-y-3">
      <label htmlFor="tracking-link" className="block text-sm font-semibold">Tracking link</label>
      <input id="tracking-link" value={link} onChange={(event) => { setLink(event.target.value); setError(''); }} required className="w-full rounded-md border border-warm-200 px-3 py-2" placeholder="Paste your HodaHub order link" />
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button className="rounded-md bg-warm-900 px-4 py-2 text-sm font-bold text-white">Track order</button>
    </form>
    <p className="mt-5 text-sm text-warm-600">Have an account? <Link href="/orders" className="underline">View your orders</Link>.</p>
  </main>;
}
