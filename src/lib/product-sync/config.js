const MB = 1_000_000;

function setting(name, fallback, min, max) {
  const value = process.env[name] === undefined ? fallback : Number(process.env[name]);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new SyncError(`Invalid product sync setting: ${name}`, 503);
  }
  return value;
}

export class SyncError extends Error {
  constructor(message, status = 422, retryAfter = 0) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export const SOURCE = 'timeskeepers';
export const LOCAL_WORKER_RUN_AFTER = '9999-01-01T00:00:00.000Z';
export const ACTIVE = ['pending', 'running'];
export const RESUMABLE = ['cancelled', 'storage_limit', 'interrupted'];
export const STORAGE_WARNING = 'Your database storage is getting full. You are approaching the free database storage limit.';
export const STOP_STORAGE = 'Product synchronization has been stopped because database storage is approaching the configured 400 MB safety limit. Existing products and previously imported data are safe. Free up storage or upgrade your database plan before continuing.';

export function syncConfig() {
  const quota = setting('PRODUCT_SYNC_QUOTA_MB', 500, 1, 100_000);
  const stop = setting('PRODUCT_SYNC_STOP_MB', 400, 1, quota);
  const warning = setting('PRODUCT_SYNC_WARN_MB', 350, 1, stop - 1);
  const reserve = setting('PRODUCT_SYNC_RESERVE_MB', 8, 1, stop - 1);
  return {
    direct: process.env.PRODUCT_SYNC_ALLOW_EMBED === 'true',
    copy: process.env.PRODUCT_SYNC_ALLOW_COPY === 'true',
    fallbackCategory: process.env.PRODUCT_SYNC_FALLBACK_CATEGORY || '',
    quotaBytes: quota * MB,
    stopBytes: stop * MB,
    warningBytes: warning * MB,
    reserveBytes: reserve * MB,
    batch: setting('PRODUCT_SYNC_BATCH_SIZE', 100, 1, 200),
    delay: setting('PRODUCT_SYNC_REQUEST_DELAY_MS', 600, 300, 5000),
    productConcurrency: setting('PRODUCT_SYNC_PRODUCT_CONCURRENCY', 4, 1, 6),
    imageConcurrency: setting('PRODUCT_SYNC_IMAGE_CONCURRENCY', 2, 1, 4),
    retention: setting('PRODUCT_SYNC_RETENTION_DAYS', 30, 1, 180),
  };
}

export function syncContinuationUrl(appUrl) {
  if (!appUrl || !URL.canParse(appUrl)) return null;
  const origin = new URL(appUrl);
  if (origin.username || origin.password || !['http:', 'https:'].includes(origin.protocol)) return null;
  if (!origin.port && ['hodahub.in', 'www.hodahub.in'].includes(origin.hostname)) {
    origin.protocol = 'https:';
    origin.hostname = 'www.hodahub.in';
  }
  return origin.protocol === 'https:' ? new URL('/api/cron/product-sync', origin) : null;
}

export function workerContinuationUrl(env = process.env) {
  if (env.PRODUCT_SYNC_CHAIN_WORKERS === 'false' || env.PRODUCT_SYNC_EXTERNAL_WORKER === 'true') return null;
  if (env.RAILWAY_ENVIRONMENT_ID) {
    const host = env.RAILWAY_PRIVATE_DOMAIN;
    const port = Number(env.PORT);
    if (host && /^[a-z0-9-]+\.railway\.internal$/i.test(host) && Number.isInteger(port) && port > 0 && port <= 65535) {
      return new URL(`http://${host}:${port}/api/cron/product-sync`);
    }
    if (env.RAILWAY_PUBLIC_DOMAIN && /^[a-z0-9.-]+$/i.test(env.RAILWAY_PUBLIC_DOMAIN)) {
      return syncContinuationUrl(`https://${env.RAILWAY_PUBLIC_DOMAIN}`);
    }
    return syncContinuationUrl(env.NEXT_PUBLIC_APP_URL);
  }
  return env.VERCEL_ENV === 'production' ? syncContinuationUrl(env.NEXT_PUBLIC_APP_URL) : null;
}

export function storageResult(bytes, config) {
  if (!Number.isSafeInteger(bytes) || bytes <= 0) {
    throw new SyncError('PostgreSQL storage could not be measured reliably.', 503);
  }
  return {
    bytes,
    quotaBytes: config.quotaBytes,
    stopBytes: config.stopBytes,
    safeRemainingBytes: Math.max(0, config.stopBytes - config.reserveBytes - bytes),
    state: bytes + config.reserveBytes >= config.stopBytes ? 'stop' : bytes >= config.warningBytes ? 'warning' : 'normal',
    measuredAt: new Date().toISOString(),
  };
}

export function storageAllows(storage, pendingBytes = 0) {
  return storage.state !== 'stop' && pendingBytes < storage.safeRemainingBytes;
}

export function estimateBytes(values) {
  return values.reduce((total, value) => total + 2048 + 3 * Buffer.byteLength(JSON.stringify(value)), 0);
}

export function storageStopMessage(config) {
  return STOP_STORAGE.replace('400 MB', `${config.stopBytes / MB} MB`);
}
