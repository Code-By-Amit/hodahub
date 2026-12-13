# Product Sync Report

HodaHub runs on Next.js and Supabase PostgreSQL. Product sync uses the existing products, categories, brands, and add-on library and keeps durable synchronization state in four separate PostgreSQL tables. It uses the app’s existing admin session and API handler.

## Enable on staging first

1. Confirm supplier permission for catalog synchronization and the permitted image delivery mode. The full importer follows public WooCommerce category and shop pagination. The second product sitemap advertised by the supplier returned HTTP 404 during inspection.
2. Apply the migration with `npm run db:migrate-product-sync -- --apply`, with `DATABASE_URL` pointing at the intended database. The plain command previews the migration.
3. An admin can confirm the use of supplier-hosted images when starting an import. For a server-wide image mode, set `PRODUCT_SYNC_ALLOW_EMBED=true` for direct images or `PRODUCT_SYNC_ALLOW_COPY=true` for licensed Cloudinary copies. Copying uses the existing Cloudinary configuration.
4. Set `PRODUCT_SYNC_FALLBACK_CATEGORY` to the slug of an existing category for products without a published supplier category. The importer creates published categories and brands when no local match exists. If a product has no published category and no fallback is configured, the report shows a retryable error.
5. Set the existing `CRON_SECRET` and `NEXT_PUBLIC_APP_URL` for scheduled and chained execution on Vercel. The worker sends HodaHub's known domain variants directly to `https://www.hodahub.in`. Other deployments should use their canonical HTTPS origin. Admin write actions use the app's existing production Redis rate limiter, which requires a working `REDIS_URL`.
6. In **Admin → Product Sync Report**, click **Sync Products**, confirm the image permission if prompted, then click **Start import**. Start the local worker if the local worker option is selected. New products are active with 10 units and COD enabled, and are excluded from the homepage and best seller selection. Existing supplier drafts also become active. Their positive stock values are kept, and the worker never resets an already-published product to 10 units. Supplier availability remains visible in the report and does not override this local stock policy.

Defaults in [.env.example](../.env.example) include 100 products per batch, a 600 ms supplier request interval, and 30-day report retention. Worker execution yields earlier when a time slice ends. Confirm the plan limit in the Supabase dashboard before changing `PRODUCT_SYNC_QUOTA_MB`.

The full worker overlaps up to four product pages and duplicate checks by default. `PRODUCT_SYNC_PRODUCT_CONCURRENCY` accepts 1–6; all requests still share the supplier request interval, and import decisions and database writes follow the queue order. `PRODUCT_SYNC_IMAGE_CONCURRENCY` controls downloads in copy and preview modes. A rate limit response pauses supplier requests and defers the next claim according to `Retry-After`.

## How records are mapped

- The supplier's WordPress post ID is the primary identity, with a canonical URL used when the ID is missing. Unique source keys, canonical URLs, and linked local product IDs prevent repeated imports. Deleted local products retain their supplier identity so they are not re-created by a later scan.
- An exact supplier URL or a unique SKU match corroborated by brand and model/name can link a local product. Other likely matches go to review. Admins can link a candidate or exclude the supplier item from future imports. The matcher uses normalized product attributes and image URLs as supporting evidence. It cannot establish identity from separately edited image files alone.
- The first import copies observed details. Later syncs update supplier metadata and can fill a missing brand on an imported product. The full sync also corrects imported draft categories once, using published breadcrumbs or product category tags. It preserves manual products, established brand links, local edits on existing active products, and products deliberately disabled after the first full sync.
- The importer reuses existing category and brand records. Known tags map to Men's Watch, Ladies Watch, Couple Watch, Sunglasses, Belts, and Bags, and other published categories use their breadcrumbs. Brand links use structured product data, the supplier's published brand filter, or verified product tag labels. A published brand without a local match is created and reused. A product with an unverified brand stays unbranded and is counted in the report.
- WooCommerce variants and attributes are captured as supplier metadata where published. The shop has no variant inventory model. Explicitly priced optional boxes from the supplier's `tk_box` markup reuse an existing active add-on or create one from a stable supplier ID. An included normal box stays included. Unpriced descriptions do not become paid options.
- Direct imports save permitted URLs from the product page in gallery order. A page with no permitted image links gets an empty gallery. Cloudinary copy mode downloads, verifies and converts images to WebP with reuse by content hash and a deterministic asset ID.

## Storage and execution

Storage is measured by summing all PostgreSQL database sizes on the connected server, including table and index storage. This matches Supabase's database-size query. Separate Supabase projects, WAL, and backups are outside this measurement. Supabase evaluates its billing quota across the organization, so check organization-wide usage in its dashboard.

The 350 MB warning and 400 MB cutoff are decimal MB. The worker reserves 8 MB by default and estimates the next batch with extra room for indexes and row overhead. It measures storage before and after batches, and pauses when it cannot measure. Other database writers can change usage independently, so the application cannot promise an exact cluster-wide ceiling.

PostgreSQL stores each checkpoint, reports, a unique active-job constraint, and an expiring worker lease. Admin report polling restores progress after refresh. Vercel runs short slices, attempts a continuation between slices in production, and invokes a daily recovery cron. Supplier backoff or a failed continuation can delay work until the next cron or admin page visit. A continuous worker can also run on an existing Node host with `npm run product-sync:worker`. It uses the same lock and network limits. Large catalogs take time at a supplier-friendly request rate.

To work locally, point `.env.local` to the intended PostgreSQL database, queue a job in admin with **Run on the local worker** selected, then run `npm run product-sync:worker`. Alternatively, queue and run a job in one command using `npm run product-sync:worker -- --start --admin=ADMIN_EMAIL --supplier-images` after confirming permission for supplier-hosted images. Keep the terminal open. Ctrl+C asks the worker to exit after its current slice. Restart the worker to continue an active job, or select **Resume** in its report first if it was cancelled or interrupted. For an old sitemap-based job interrupted by an HTTP 404, start a new full catalog job. Existing product links are reused.

With `npm run dev`, the local admin report can also run a local-only job. Choose **Resume** in the saved report and keep the report tab open while the development server processes subsequent batches.

The migration adds `product_sync_jobs`, `product_sync_entries`, `product_sync_sources`, and `product_sync_images` with row-level security enabled. It includes the active-job index, history and queue indexes, source identity/URL/product uniqueness, and an image hash primary key. Existing product, order, and account tables are not altered.

## APIs

| Endpoint | Operation |
| --- | --- |
| `GET /api/admin/product-sync` | Current progress, storage, and paginated history |
| `GET /api/admin/product-sync?view=products` | Paginated linked supplier products |
| `GET /api/admin/product-sync?view=storage` | Current storage measurement |
| `POST /api/admin/product-sync` | Start, stop, continue, resume, or retry a bounded batch of eligible failures |
| `GET /api/admin/product-sync/:id` | Report and paginated failures/duplicate candidates |
| `PATCH /api/admin/product-sync/:id` | Link a duplicate candidate or exclude the supplier item |
| `GET /api/cron/product-sync` | Cron-secret protected scheduler |
| `POST /api/cron/product-sync` | Cron-secret protected continuation |

## Verification

`npm run test:units` runs the isolated PostgreSQL fixtures alongside existing regression tests. To include the read-only eight-product Timeskeepers sample, run PowerShell with `$env:PRODUCT_SYNC_LIVE_SAMPLE='true'; node --test tests/product-sync.test.mjs`. The tests use a disposable database and mocked measurements. The sample does not require production credentials.
