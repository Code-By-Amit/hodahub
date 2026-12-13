import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { SyncError } from './config.js';

export async function verifiedImage(bytes) {
  try {
    const pipeline = sharp(bytes, { limitInputPixels: 24_000_000, failOn: 'error' });
    const { width, height, format } = await pipeline.metadata();
    if (!width || !height || !['jpeg', 'png', 'webp', 'gif', 'heif'].includes(format)) throw new Error('Invalid image');
    return await pipeline.resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).webp({ quality: 83 }).toBuffer();
  } catch {
    throw new SyncError('Supplier image could not be validated.');
  }
}

async function cloudinaryUpload(webp, hash, deadline) {
  const cloud = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const key = process.env.CLOUDINARY_API_KEY;
  const secret = process.env.CLOUDINARY_API_SECRET;
  if (!cloud || !/^[a-z0-9_-]+$/i.test(cloud) || !key || !secret) {
    throw new SyncError('Cloudinary is not configured for supplier uploads.', 503);
  }
  if (deadline - Date.now() < 1000) throw new SyncError('Worker time slice ended.', 503, 1);
  const fields = { overwrite: 'false', public_id: `supplier-sync/${hash}`, timestamp: String(Math.floor(Date.now() / 1000)) };
  const signature = createHash('sha1').update(new URLSearchParams(fields).toString().replace('%2F', '/') + secret).digest('hex');
  const body = new FormData();
  body.set('file', new Blob([webp], { type: 'image/webp' }), 'product.webp');
  for (const [field, value] of Object.entries(fields)) body.set(field, value);
  body.set('api_key', key);
  body.set('signature', signature);
  try {
    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, {
      method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(Math.min(8000, deadline - Date.now())),
    });
    const result = await response.json();
    const prefix = `https://res.cloudinary.com/${cloud}/image/upload/`;
    const suffix = `/${fields.public_id}.webp`;
    if (response.status === 409) {
      const existing = `${prefix}${fields.public_id}.webp`;
      const check = await fetch(existing, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(3000) });
      if (check.ok && /^image\//.test(check.headers.get('content-type'))) return { url: existing, reused: true };
    }
    if (!response.ok || !result.secure_url?.startsWith(prefix) || !result.secure_url.endsWith(suffix)) {
      throw new Error('Unexpected upload response');
    }
    return { url: result.secure_url, reused: result.existing === true };
  } catch {
    throw new SyncError('Cloudinary could not store the validated image.', 503);
  }
}

async function prepareImage(url, read, config) {
  if (config.direct) {
    try {
      return { url, direct: true, webp: await verifiedImage(await read(url, 'embed')) };
    } catch (error) {
      if (error.retryAfter || (!config.copy && error.status === 503)) throw error;
    }
  }
  if (!config.copy) return null;
  try {
    return { url, direct: false, webp: await verifiedImage(await read(url, 'image')) };
  } catch (error) {
    if (error.retryAfter || error.status === 503) throw error;
    return null;
  }
}

export async function resolveImages({ urls, read, config, dryRun, lookupHash, deadline, upload = cloudinaryUpload }) {
  const images = [];
  const assets = new Map();
  const counts = { externalImages: 0, reusedCloudinary: 0, uploadedImages: 0, plannedUploads: 0 };
  const hashes = new Set();
  const concurrency = config.imageConcurrency ?? 2;
  for (let offset = 0; offset < urls.length; offset += concurrency) {
    // Wait for in-flight requests before releasing the worker lease on a supplier pause.
    const group = await Promise.allSettled(urls.slice(offset, offset + concurrency)
      .map(url => prepareImage(url, read, config)));
    const failures = group.filter(result => result.status === 'rejected').map(result => result.reason);
    const failure = failures.reduce((selected, error) =>
      !selected || (error.retryAfter || 0) > (selected.retryAfter || 0) ? error : selected, null);
    if (failure) throw failure;
    for (const { value } of group) {
      if (!value) continue;
      const { url, direct, webp } = value;
      const hash = createHash('sha256').update(webp).digest('hex');
      if (hashes.has(hash)) continue;
      hashes.add(hash);
      if (direct) {
        images.push(url);
        counts.externalImages++;
        continue;
      }
      const existing = await lookupHash(hash);
      if (existing) {
        images.push(existing);
        counts.reusedCloudinary++;
      } else if (dryRun) {
        counts.plannedUploads++;
      } else {
        const asset = await upload(webp, hash, deadline);
        images.push(asset.url);
        assets.set(hash, asset.url);
        counts[asset.reused ? 'reusedCloudinary' : 'uploadedImages']++;
      }
    }
  }
  return { images, assets, counts };
}
