'use client';

import { useState } from 'react';
import Image from 'next/image';
import imageLoader, { isCloudinaryUpload } from '@/lib/image-loader';
import { canOptimizeOnServer } from '@/lib/image-policy.mjs';

const hybrid = process.env.NEXT_PUBLIC_IMAGE_OPTIMIZATION_MODE === 'hybrid';

export default function StoreImage({ src, alt = '', unoptimized, onError, ...props }) {
  const [failedSource, setFailedSource] = useState(null);
  if (!hybrid) return <Image {...props} src={src} alt={alt} unoptimized={unoptimized} onError={onError} />;

  const cloudinary = isCloudinaryUpload(src);
  const direct = unoptimized || failedSource === src || (!cloudinary && !canOptimizeOnServer(src));
  return (
    <Image {...props} src={src} alt={alt} unoptimized={direct}
      {...(cloudinary && !direct ? { loader: imageLoader } : {})}
      onError={(event) => {
        // If a transformation or upstream proxy fails, try the original URL once.
        if (!direct) setFailedSource(src);
        else onError?.(event);
      }} />
  );
}
