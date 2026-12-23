'use client';

function cloudinaryUpload(src) {
  let url;
  try {
    url = new URL(src);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || url.port || url.username || url.password) return null;

  const match = url.pathname.match(/^\/([^/]+)\/image\/upload\/(.+)$/);
  if (!match || match[2].startsWith('s--')) return null;
  return { url, match };
}

export function isCloudinaryUpload(src) {
  return Boolean(cloudinaryUpload(src));
}

// Cloudinary handles resizing and compression directly from its CDN.
export default function imageLoader({ src, width }) {
  const upload = cloudinaryUpload(src);
  if (!upload) return src;
  const { url, match } = upload;

  url.pathname = `/${match[1]}/image/upload/f_auto,q_auto,c_limit,w_${width}/${match[2]}`;
  return url.toString();
}
