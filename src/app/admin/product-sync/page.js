'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Database, Package, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import ActionButton from '@/components/ui/ActionButton';
import Modal, { ConfirmModal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/lib/apiClient';

const endpoint = '/api/admin/product-sync';
const panel = 'rounded-xl border border-warm-200 bg-white p-4 shadow-2xs sm:p-5';
const statusLabels = {
  pending: 'Pending', running: 'Running', completed: 'Completed', errors: 'Completed with errors',
  failed: 'Failed', cancelled: 'Cancelled', storage_limit: 'Stopped due to storage limit', interrupted: 'Interrupted',
};
const phaseLabels = {
  queued: 'Waiting for a worker', discovering: 'Discovering products', scanning: 'Scanning product sitemaps',
  scanning_catalog: 'Scanning supplier category and shop pages', publishing_drafts: 'Publishing existing supplier drafts',
  checking_products: 'Checking existing products', processing_images: 'Processing product images',
  importing: 'Preparing product imports', updating: 'Saving synchronization results', checking_storage: 'Checking database storage',
  finalizing: 'Finalizing synchronization', backoff: 'Waiting for the supplier to allow requests',
};
const productMetrics = [
  ['discovered', 'Discovered'], ['processed', 'Processed'], ['imported', 'Imported'],
  ['skipped', 'Unchanged or skipped'], ['updated', 'Supplier data updated'], ['matched', 'Local products matched'],
  ['duplicate', 'Possible duplicates'], ['failed', 'Failed'], ['unavailable', 'Supplier unavailable'],
];
const imageMetrics = [
  ['externalImages', 'Direct image URLs'], ['reusedCloudinary', 'Cloudinary images reused'],
  ['uploadedImages', 'Cloudinary uploads'], ['boxOptions', 'Box options found'], ['linkedBoxes', 'Box links prepared'],
];
const creationMetrics = [
  ['newCategories', 'Categories'], ['newBrands', 'Brands'], ['newBoxes', 'Boxes'],
];
const catalogMetrics = [
  ['catalogPages', 'Catalog pages scanned'], ['activated', 'Existing drafts activated'],
  ['brandsBackfilled', 'Existing brands linked'], ['categoriesCorrected', 'Existing categories corrected'],
  ['brandsUnresolved', 'New products without a verified brand'],
];
const confirmMessage = 'This will scan the authorized supplier catalog, import new products and synchronize existing imported products. Existing manually managed product information will be protected, and duplicate products will not be created. Do you want to continue?';
const activeStatus = (status) => status === 'pending' || status === 'running';
const date = (value) => value ? new Date(value).toLocaleString() : '—';
const mb = (bytes) => Number.isFinite(bytes) ? `${(bytes / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 2 })} MB` : '—';
const time = (ms) => {
  const seconds = Math.floor((ms || 0) / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

function Status({ status }) {
  const colors = status === 'completed' ? 'bg-emerald-50 text-emerald-800'
    : activeStatus(status) ? 'bg-blue-50 text-blue-800'
      : status === 'failed' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-800';
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${colors}`}>{statusLabels[status] || 'Idle'}</span>;
}

function Metric({ label, value, note }) {
  return (
    <div className="min-w-0 rounded-lg border border-warm-200 bg-white px-3 py-2.5">
      <dt className="text-xs text-warm-600">{label}</dt>
      <dd className="mt-1 text-sm font-semibold text-warm-900">{value}</dd>
      {note && <dd className="mt-1 text-[11px] text-warm-500">{note}</dd>}
    </div>
  );
}

function Pager({ page, more, setPage }) {
  if (page === 1 && !more) return null;
  return (
    <div className="mt-3 flex items-center justify-end gap-2 text-xs text-warm-600">
      <ActionButton disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</ActionButton>
      <span>Page {page}</span>
      <ActionButton disabled={!more} onClick={() => setPage(page + 1)}>Next</ActionButton>
    </div>
  );
}

function JobSummary({ job }) {
  const counts = job.counts;
  const processMetrics = productMetrics.map(([key, label]) =>
    job.dryRun && key === 'imported' ? ['planned', 'Drafts planned'] : [key, label]);
  const mediaMetrics = imageMetrics.map(([key, label]) =>
    job.dryRun && key === 'uploadedImages' ? ['plannedUploads', 'Uploads planned'] : [key, label]);
  return (
    <>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {[...processMetrics, ...mediaMetrics].map(([key, label]) => <Metric key={key} label={label} value={counts[key] || 0} />)}
        {creationMetrics.map(([key, label]) => <Metric key={key} label={`${label} ${job.dryRun ? 'planned' : 'created'}`} value={counts[key] || 0} />)}
        {job.fullCatalog && catalogMetrics.map(([key, label]) => <Metric key={key} label={label} value={counts[key] || 0} />)}
      </dl>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label="Duration" value={time(job.durationMs)} />
        <Metric label="Storage before" value={mb(job.storageBefore)} />
        <Metric label="Storage after latest checkpoint" value={mb(job.storageAfter)} />
        <Metric label="Observed storage growth" value={mb(job.estimatedAdded)} note="Includes other database activity" />
      </dl>
    </>
  );
}

export default function ProductSyncPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [historyPage, setHistoryPage] = useState(1);
  const [reportId, setReportId] = useState(null);
  const [reportPage, setReportPage] = useState(1);
  const [confirm, setConfirm] = useState(null);
  const [useSupplierImages, setUseSupplierImages] = useState(false);
  const [includeBoxes, setIncludeBoxes] = useState(true);
  const [localOnly, setLocalOnly] = useState(process.env.NODE_ENV === 'development');
  const [showSupplierProducts, setShowSupplierProducts] = useState(false);
  const [supplierPage, setSupplierPage] = useState(1);
  const dashboard = useQuery({
    queryKey: ['product-sync', historyPage],
    queryFn: ({ signal }) => api.get(`${endpoint}?page=${historyPage}`, { signal }),
    refetchInterval: ({ state }) => state.data?.active ? 7000 : 30_000,
  });
  const data = dashboard.data;
  const active = data?.active;
  const canRunLocalWorker = Boolean(data?.canRunLocalWorker);
  const externalWorker = Boolean(data?.externalWorker);
  const latest = historyPage === 1 ? data?.history?.[0] : null;
  const selectedId = reportId || latest?.id;
  const report = useQuery({
    queryKey: ['product-sync-report', selectedId, reportPage],
    queryFn: ({ signal }) => api.get(`${endpoint}/${selectedId}?page=${reportPage}`, { signal }),
    enabled: Boolean(selectedId && selectedId !== active?.id),
  });
  const reportData = report.data;
  const supplier = useQuery({
    queryKey: ['product-sync-products', supplierPage],
    queryFn: ({ signal }) => api.get(`${endpoint}?view=products&page=${supplierPage}`, { signal }),
    enabled: Boolean(data?.ready && showSupplierProducts),
  });

  useEffect(() => {
    if (externalWorker || !active || active.stopRequested || (active.localOnly && !canRunLocalWorker)) return;
    if (active.leaseUntil && new Date(active.leaseUntil).getTime() > Date.now()) return;
    if (new Date(active.runAfter).getTime() > Date.now()) return;
    api.post(endpoint, { action: 'continue' }).catch(() => {});
  }, [active, canRunLocalWorker, externalWorker, dashboard.dataUpdatedAt]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['product-sync'] });
    queryClient.invalidateQueries({ queryKey: ['product-sync-report'] });
    queryClient.invalidateQueries({ queryKey: ['product-sync-products'] });
  };
  const action = useMutation({
    mutationFn: (payload) => api.post(endpoint, payload),
    onSuccess: (result, payload) => {
      setConfirm(null);
      if (payload.action !== 'stop') {
        setHistoryPage(1);
        setReportPage(1);
        setReportId(result.id);
      }
      toast.success(payload.action === 'stop' ? 'Stop requested.' : 'Product synchronization has started.');
      refresh();
    },
    onError: (error) => { toast.error(error.message); refresh(); },
  });
  const review = useMutation({
    mutationFn: ({ entryId, productId }) => api.patch(`${endpoint}/${selectedId}`, { entryId, productId }),
    onSuccess: () => { setConfirm(null); toast.success('Review saved.'); refresh(); },
    onError: (error) => toast.error(error.message),
  });
  const storage = data?.storage;
  const ready = data?.ready && storage?.state && storage.state !== 'stop';
  const starting = confirm?.type === 'start';
  const needsImageSelection = !data?.imageEnabled;
  const job = reportData?.job;
  const activeCounts = active?.counts || {};
  const percent = active?.totalKnown && activeCounts.discovered
    ? Math.min(100, Math.round((activeCounts.processed || 0) / activeCounts.discovered * 100))
    : undefined;
  const selectReport = (id) => { setReportId(id); setReportPage(1); };

  return (
    <div className="mx-auto max-w-[1400px] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-warm-900 sm:text-lg">Product Sync Report</h1>
          <p className="mt-1 text-xs text-warm-600">Timeskeepers catalog imports and supplier updates</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {active && <ActionButton size="md" variant="danger" disabled={active.stopRequested} onClick={() => setConfirm({ type: 'stop', id: active.id })}>
            {active.stopRequested ? 'Stopping…' : 'Stop Sync'}
          </ActionButton>}
          <ActionButton size="md" variant="primary" icon={<RefreshCw className="h-4 w-4" />}
            disabled={!ready || Boolean(active)} onClick={() => {
              setUseSupplierImages(false);
              setConfirm({ type: 'start' });
            }}>
            Sync Products
          </ActionButton>
        </div>
      </div>

      {dashboard.isPending && <p className="text-sm text-warm-500" role="status">Loading synchronization report…</p>}
      {(dashboard.error || data?.notice || storage?.error || storage?.state === 'warning' || storage?.state === 'stop') && (
        <div role="status" className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <div className="space-y-1">
            {dashboard.error && <p>{dashboard.error.message}</p>}
            {data?.notice && <p>{data.notice}</p>}
            {storage?.error && <p>{storage.error}</p>}
            {storage?.state === 'warning' && <p>Your database storage is getting full. You are approaching the free database storage limit.</p>}
            {storage?.state === 'stop' && <p>Storage is approaching the {mb(storage.stopBytes)} sync limit. Free up storage or upgrade the database before continuing.</p>}
          </div>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <section className={panel}>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-warm-900"><RefreshCw className="h-4 w-4 text-brand-600" /> Synchronization</h2>
          <dl className="mt-3 grid grid-cols-2 gap-2">
            <Metric label="Current status" value={<Status status={active?.status} />} />
            <Metric label="Last successful sync" value={date(data?.lastSuccess)} />
          </dl>
        </section>
        <section className={panel}>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-warm-900"><Package className="h-4 w-4 text-brand-600" /> Products</h2>
          <dl className="mt-3"><Metric label="Total imported products" value={data?.totalImported ?? '—'} /></dl>
        </section>
        <section className={`${panel} md:col-span-2 xl:col-span-1`}>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-warm-900"><Database className="h-4 w-4 text-brand-600" /> PostgreSQL storage</h2>
          <dl className="mt-3 grid grid-cols-3 gap-2">
            <Metric label="Measured usage" value={mb(storage?.bytes)} />
            <Metric label="Plan limit" value={mb(storage?.quotaBytes)} />
            <Metric label="Safe sync space" value={mb(storage?.safeRemainingBytes)} />
          </dl>
          {storage?.measuredAt && <p className="mt-2 text-[11px] text-warm-500">Measured {date(storage.measuredAt)} · {storage.databases} PostgreSQL database(s)</p>}
        </section>
      </div>

      {active && (
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-warm-900">Synchronization progress {active.dryRun && '· Dry run'}</h2>
            <Status status={active.status} />
          </div>
          <p className="mt-2 text-xs text-warm-600" role="status">{phaseLabels[active.phase] || 'Waiting for the next batch'}{percent !== undefined && ` · ${percent}%`}</p>
          {externalWorker && <p className="mt-1 text-xs text-warm-600">Background worker</p>}
          {!externalWorker && active.localOnly && <p className="mt-1 text-xs text-warm-600">{canRunLocalWorker
            ? 'Keep this report open to continue on the local development server.'
            : <>Local worker · <code>npm run product-sync:worker</code></>}</p>}
          <progress aria-label="Product synchronization progress" className="mt-2 h-2 w-full accent-brand-600" max={100} value={percent} />
          {active.reason && <p className="mt-2 text-xs text-amber-800">{active.reason} {active.phase === 'backoff' && `Next attempt after ${date(active.runAfter)}.`}</p>}
          {active.stopRequested && <p className="mt-2 text-xs text-warm-600">Stopping at a safe checkpoint.</p>}
          <JobSummary job={active} />
        </section>
      )}

      {report.error && <p className="text-xs text-red-700" role="alert">{report.error.message}</p>}
      {job && (
        <section className={panel}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-warm-900">{job.id === latest?.id ? 'Latest synchronization summary' : 'Synchronization report'} {job.dryRun && '· Dry run'}</h2>
              <p className="mt-1 text-xs text-warm-600">{job.admin} · {date(job.startedAt || job.createdAt)} → {date(job.finishedAt)}</p>
              <p className="mt-1 break-all font-mono text-[10px] text-warm-500">{job.id}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Status status={job.status} />
              {!job.dryRun && (job.fullCatalog || !job.reason?.includes('Supplier returned HTTP 404.')) &&
                ['interrupted', 'storage_limit', 'cancelled'].includes(job.status) &&
                <ActionButton disabled={!ready || Boolean(active)} onClick={() => setConfirm({ type: 'resume', id: job.id })}>Resume</ActionButton>}
              {!job.dryRun && reportData.retryable > 0 && <ActionButton disabled={!ready || Boolean(active)}
                onClick={() => setConfirm({ type: 'retry', id: job.id })}>Retry failed ({reportData.retryable})</ActionButton>}
            </div>
          </div>
          {job.reason && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{job.reason}</p>}
          {job.status === 'interrupted' && !job.fullCatalog && job.reason?.includes('Supplier returned HTTP 404.') &&
            <p className="mt-2 text-xs text-warm-600">Start a new sync to use category and shop pagination. Existing product links will be reused.</p>}
          {job.dryRun && <p className="mt-2 text-xs text-warm-600">This preview shows what the import would create.</p>}
          <JobSummary job={job} />
          {reportData.entries.length > 0 && (
            <div className="mt-4 border-t border-warm-200 pt-4">
              <h3 className="mb-2 text-sm font-semibold text-warm-900">Failures and duplicate reviews</h3>
              <ul className="divide-y divide-warm-100">
                {reportData.entries.map((entry) => (
                  <li key={entry.id} className="space-y-1 py-2.5 text-xs">
                    <a href={entry.url} target="_blank" rel="noreferrer" className="break-all font-medium text-brand-700 hover:underline">{entry.url}</a>
                    <p className="text-warm-600">{entry.reason}</p>
                    {entry.outcome === 'duplicate' && (
                      <div className="flex flex-wrap items-center gap-2">
                        {entry.candidates.map((candidate) => (
                          <div key={candidate.id} className="flex items-center gap-2 rounded-lg border border-warm-200 px-2 py-1">
                            <Link href={`/admin/products/${candidate.id}/edit`} target="_blank" className="text-warm-800 hover:underline">{candidate.name}</Link>
                            {!job.dryRun && <ActionButton size="xs" disabled={Boolean(active)}
                              onClick={() => setConfirm({ type: 'link', entryId: entry.id, productId: candidate.id, name: candidate.name })}>Link</ActionButton>}
                          </div>
                        ))}
                        {!job.dryRun && <ActionButton size="xs" disabled={Boolean(active)}
                          onClick={() => setConfirm({ type: 'dismiss', entryId: entry.id, productId: null })}>Exclude supplier item</ActionButton>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <Pager page={reportPage} more={reportData.more} setPage={setReportPage} />
            </div>
          )}
        </section>
      )}

      {data?.ready && (
        <section className={panel}>
          <h2 className="mb-3 text-sm font-semibold text-warm-900">Recent synchronization history</h2>
          {data.history.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="border-b border-warm-200 text-warm-600">
                  <tr>{['Started', 'Admin', 'Status', 'Results', 'Storage before → after', ''].map((label) =>
                    <th key={label} scope="col" className="px-2 py-2 font-semibold">{label}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-warm-100">
                  {data.history.map((item) => (
                    <tr key={item.id}>
                      <td className="whitespace-nowrap px-2 py-2">
                        {date(item.startedAt || item.createdAt)}
                        {item.finishedAt && <p className="mt-0.5 text-[11px] text-warm-500">{date(item.finishedAt)} · {time(item.durationMs)}</p>}
                      </td>
                      <td className="px-2 py-2">{item.admin}</td>
                      <td className="px-2 py-2"><Status status={item.status} /> {item.dryRun && <span className="text-warm-500">Dry run</span>}</td>
                      <td className="px-2 py-2 tabular-nums">{item.dryRun
                        ? `${item.counts.planned || 0} drafts planned · ${item.counts.failed || 0} failed`
                        : `${item.counts.imported || 0} imported · ${item.counts.updated || 0} updated · ${item.counts.skipped || 0} skipped · ${item.counts.failed || 0} failed`}</td>
                      <td className="whitespace-nowrap px-2 py-2 tabular-nums">{mb(item.storageBefore)} → {mb(item.storageAfter)}</td>
                      <td className="px-2 py-2"><ActionButton size="xs" disabled={activeStatus(item.status)} onClick={() => selectReport(item.id)}>View report</ActionButton></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="text-xs text-warm-600">No synchronizations recorded.</p>}
          <Pager page={historyPage} more={data.more} setPage={setHistoryPage} />
        </section>
      )}

      {data?.ready && (
        <section className={panel}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-warm-900">Linked supplier products</h2>
            <ActionButton onClick={() => setShowSupplierProducts(!showSupplierProducts)}>{showSupplierProducts ? 'Hide products' : 'View products'}</ActionButton>
          </div>
          {showSupplierProducts && supplier.error && <p className="mt-3 text-xs text-red-700">{supplier.error.message}</p>}
          {showSupplierProducts && supplier.isPending && <p className="mt-3 text-xs text-warm-600" role="status">Loading supplier products…</p>}
          {showSupplierProducts && supplier.data && (
            <>
              <ul className="mt-2 divide-y divide-warm-100">
                {supplier.data.products.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-xs">
                    <div>
                      <Link href={`/admin/products/${item.product_id}/edit`} className="font-semibold text-warm-900 hover:underline">{item.local_name}</Link>
                      <p className="mt-1 text-warm-600">{item.sku || item.id} · {item.availability?.replace(/([a-z])([A-Z])/g, '$1 $2') || 'Availability unpublished'}</p>
                      {item.options?.length > 0 && <p className="mt-1 text-warm-600">{item.options.map((option) =>
                        `${option.label} (${option.included ? 'included' : `₹${option.price}`})`).join(' · ')}</p>}
                    </div>
                    <div className="text-right">
                      <p className="font-medium text-warm-900">{item.price ? `₹${item.price}` : 'Price unpublished'}</p>
                      <a href={item.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-brand-700 hover:underline">Supplier page</a>
                    </div>
                  </li>
                ))}
              </ul>
              {supplier.data.products.length === 0 && <p className="mt-3 text-xs text-warm-600">No linked products.</p>}
              <Pager page={supplierPage} more={supplier.data.more} setPage={setSupplierPage} />
            </>
          )}
        </section>
      )}

      <Modal isOpen={starting} onClose={() => !action.isPending && setConfirm(null)}
        title="Confirm Product Synchronization" size="md">
        <div className="space-y-3 text-sm text-warm-700">
          <p>{confirmMessage}</p>
          <p className="text-xs text-warm-600">New products and existing supplier drafts become active with 10 units by default and stay off the homepage. Review supplier availability before selling.</p>
          {needsImageSelection && <label className="flex items-start gap-2 rounded-lg border border-warm-200 p-3 text-xs">
            <input type="checkbox" checked={useSupplierImages} disabled={action.isPending}
              onChange={(event) => setUseSupplierImages(event.target.checked)} />
            <span>I have permission to use Timeskeepers-hosted images for this import.</span>
          </label>}
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={includeBoxes} disabled={action.isPending}
            onChange={(event) => setIncludeBoxes(event.target.checked)} /> Include supplier box options</label>
          {!externalWorker && <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={localOnly} disabled={action.isPending}
            onChange={(event) => setLocalOnly(event.target.checked)} />
            <span>{canRunLocalWorker ? 'Run on this development server' : <>Run on the local worker <code>npm run product-sync:worker</code></>}</span>
          </label>}
          <div className="flex justify-end gap-2 pt-2">
            <ActionButton size="md" disabled={action.isPending} onClick={() => setConfirm(null)}>Cancel</ActionButton>
            <ActionButton size="md" variant="primary" loading={action.isPending}
              disabled={!ready || Boolean(active) || needsImageSelection && !useSupplierImages}
              onClick={() => action.mutate({ action: 'start', confirmed: true, dryRun: false, includeBoxes, localOnly: externalWorker ? false : localOnly,
                useSupplierImages: needsImageSelection && useSupplierImages })}>
              Start import
            </ActionButton>
          </div>
        </div>
      </Modal>
      {confirm && !starting && <ConfirmModal isOpen
        onClose={() => setConfirm(null)} onConfirm={() => {
          if (!confirm) return;
          if (confirm.entryId) review.mutate({ entryId: confirm.entryId, productId: confirm.productId });
          else action.mutate({ action: confirm.type, jobId: confirm.id });
        }}
        title={{ stop: 'Stop Product Synchronization', retry: 'Retry Failed Products', resume: 'Resume Product Synchronization',
          link: 'Link Existing Product', dismiss: 'Exclude Supplier Item' }[confirm?.type]}
        message={{ stop: 'The worker will stop at a safe checkpoint and keep completed batches.',
          retry: 'Retry eligible failed products in batches using this report.',
          resume: 'Continue from this report’s saved checkpoint.',
          link: `Link this supplier item to ${confirm?.name || 'the selected product'}?`,
          dismiss: 'Exclude this supplier item from future imports?' }[confirm?.type]}
        confirmText={{ stop: 'Stop Sync', retry: 'Retry', resume: 'Resume', link: 'Link product', dismiss: 'Exclude item' }[confirm?.type]}
        variant={['stop', 'dismiss'].includes(confirm?.type) ? 'danger' : 'primary'}
      />}
    </div>
  );
}
