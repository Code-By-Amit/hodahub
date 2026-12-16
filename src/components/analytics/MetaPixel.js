'use client';

import { Suspense, useEffect, useRef } from 'react';
import Script from 'next/script';
import { usePathname, useSearchParams } from 'next/navigation';
import { isMetaPixelPage, PIXEL_ID, setMetaPixelConsent, setMetaPixelReady, track } from '@/lib/metaPixel';
import { getConsent } from '@/lib/consent';
import useConsent from '@/hooks/useConsent';

function RouteChangeTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastPage = useRef(null);

  useEffect(() => {
    const page = pathname + '?' + searchParams.toString();
    if (lastPage.current === page) return;
    lastPage.current = page;
    installStub(PIXEL_ID);
    track('PageView');
  }, [pathname, searchParams]);

  return null;
}

// Installs the fbq stub before the SDK is ready.
// fbevents.js upgrades the stub's queue into the real implementation.
function installStub(pixelId) {
  if (typeof window === 'undefined') return;
  if (!window.fbq) {
    const n = function (...args) {
      if (n.callMethod) n.callMethod.apply(n, args);
      else n.queue.push(args);
    };
    window.fbq = n;
    window._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = '2.0';
    n.queue = [];
  }
  setMetaPixelConsent(true);
  if (!window._fbq_initialized) {
    window._fbq_initialized = true;
    window.fbq('init', pixelId);
  }
}

export default function MetaPixel() {
  const pathname = usePathname();
  const granted = useConsent() === 'granted';
  const enabled = Boolean(PIXEL_ID) && granted && isMetaPixelPage(pathname);
  useEffect(() => {
    if (!enabled) setMetaPixelConsent(false);
  }, [enabled]);

  function handleReady() {
    if (getConsent() === 'granted' && isMetaPixelPage(window.location.pathname)) installStub(PIXEL_ID);
    setMetaPixelReady();
  }

  if (!enabled) return null;

  return (
    <>
      <Script
        id="meta-pixel"
        src="https://connect.facebook.net/en_US/fbevents.js"
        strategy="afterInteractive"
        onReady={handleReady}
        onError={() => console.warn('[MetaPixel] fbevents.js failed to load — ad blocker?')}
      />
      <noscript>
        <img
          height="1"
          width="1"
          style={{ display: 'none' }}
          src={`https://www.facebook.com/tr?id=${PIXEL_ID}&ev=PageView&noscript=1`}
          alt=""
        />
      </noscript>
      <Suspense fallback={null}>
        <RouteChangeTracker />
      </Suspense>
    </>
  );
}
