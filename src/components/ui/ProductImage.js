'use client';

import Image from '@/components/ui/StoreImage';
import { Package } from 'lucide-react';
import { useState } from 'react';

export default function ProductImage({ src, alt, fill, ...props }) {
  const [failed, setFailed] = useState(null);
  if (!src || failed === src) {
    return (
      <div className={`${fill ? 'absolute inset-0' : 'h-full w-full'} grid place-items-center bg-warm-100 text-warm-400`}
        role={alt ? 'img' : undefined} aria-label={alt ? `Image unavailable for ${alt}` : undefined}>
        <Package aria-hidden="true" className="h-6 w-6" />
      </div>
    );
  }
  return <Image src={src} alt={alt} fill={fill} {...props} onError={() => setFailed(src)} />;
}
