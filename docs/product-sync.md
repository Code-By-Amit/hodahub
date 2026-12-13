# Product Sync Report

HodaHub runs on Next.js and Supabase PostgreSQL. Product sync uses the existing products, categories, brands, and add-on library and keeps durable synchronization state in four separate PostgreSQL tables. It uses the app’s existing admin session and API handler.

## Enable on staging first

1. Confirm supplier permission for catalog synchronization and the permitted image delivery mode. The supplier publishes a WooCommerce sitemap and product HTML. A public WooCommerce Store API request returned HTTP 403 during inspection. The importer uses the sitemap and public HTML.
2. Apply the migration with `npm run db:migrate-product-sync -- --apply`, with `DATABASE_URL` pointing at the intended database. The plain command previews the migration.
3. An admin can confirm the use of supplier-hosted images when starting an import. For a server-wide image mode, set `PRODUCT_SYNC_ALLOW_EMBED=true` for direct images or `PRODUCT_SYNC_ALLOW_COPY=true` for licensed Cloudinary copies. Copying uses the existing Cloudinary configuration.
4. Set `PRODUCT_SYNC_FALLBACK_CATEGORY` to the slug of an existing category for products without a published supplier category. The importer creates published categories and brands when no local match exists. If a product has no published category and no fallback is configured, the report shows a retryable error.
5. Set the existing `CRON_SECRET` and `NEXT_PUBLIC_APP_URL` for scheduled and chained execution on Vercel. The worker sends HodaHub's known domain variants directly to `https://www.hodahub.in`. Other deployments should use their canonical HTTPS origin. Admin write actions use the app's existing production Redis rate limiter, which requires a working `REDIS_URL`.
6. In **Admin → Product Sync Report**, click **Sync Products**, confirm the image permission if prompted, then click **Start import**. New watches are drafts with zero local stock. Check the selling price, category, stock, checkout settings, and box options before activating them.

Defaults in [.env.example](../.env.example) include 100 products per batch, a 600 ms supplier request interval, and 30-day report retention. Worker execution yields earlier when a time slice ends. Confirm the plan limit in the Supabase dashboard before changing `PRODUCT_SYNC_QUOTA_MB`.

The worker preloads the next product page and database matches while preparing the current product. Draft decisions and database writes follow the original product order. `PRODUCT_SYNC_IMAGE_CONCURRENCY` accepts 1–4 and defaults to two for image downloads in copy and preview modes. Concurrent downloads share the supplier request interval. A rate limit response pauses new supplier requests for the remaining slice and defers the next claim according to `Retry-After`.

## How records are mapped

- The supplier's WordPress post ID is the primary identity, with a canonical URL used when the ID is missing. Unique source keys, canonical URLs, and linked local product IDs prevent repeated imports. Deleted local products retain their supplier identity so they are not re-created by a later scan.
- An exact supplier URL or a unique SKU match corroborated by brand and model/name can link a local product. Other likely matches go to review. Admins can link a candidate or exclude the supplier item from future imports. The matcher uses normalized product attributes and image URLs as supporting evidence. It cannot establish identity from separately edited image files alone.
- The first import copies observed details. Later syncs change supplier metadata only. They preserve local titles, descriptions, category, prices, inventory, images, and add-ons. Missing sitemap items are left alone. The source panel shows the latest observed price, availability, and box options.
- A new draft reuses matching local categories and brands. For an unmatched published category, the importer creates the missing breadcrumb path and links the deepest category. It creates a published brand once, then reuses it. Missing brand data leaves the draft unbranded. Ambiguous local matches appear as retryable report entries for admin review.
- WooCommerce variants and attributes are captured as supplier metadata where published. The shop has no variant inventory model. Explicitly priced optional boxes from the supplier's `tk_box` markup reuse an existing active add-on or create one from a stable supplier ID. An included normal box stays included. Unpriced descriptions do not become paid options.
- Direct imports save the permitted image URLs parsed from each product page in gallery order. A product page with no permitted image links creates a draft with an empty gallery for manual review. Cloudinary copy mode downloads, verifies and converts images to WebP with reuse by content hash and a deterministic asset ID.

## Storage and execution

Storage is measured by summing all PostgreSQL database sizes on the connected server, including table and index storage. This matches Supabase's database-size query. Separate Supabase projects, WAL, and backups are outside this measurement. Supabase evaluates its billing quota across the organization, so check organization-wide usage in its dashboard.

The 350 MB warning and 400 MB cutoff are decimal MB. The worker reserves 8 MB by default and estimates the next batch with extra room for indexes and row overhead. It measures storage before and after batches, and pauses when it cannot measure. Other database writers can change usage independently, so the application cannot promise an exact cluster-wide ceiling.

PostgreSQL stores each checkpoint, reports, a unique active-job constraint, and an expiring worker lease. Admin report polling restores progress after refresh. Vercel runs short slices, attempts a continuation between slices in production, and invokes a daily recovery cron. Supplier backoff or a failed continuation can delay work until the next cron or admin page visit. A continuous worker can also run on an existing Node host with `npm run product-sync:worker`. It uses the same lock and network limits. Large catalogs take time at a supplier-friendly request rate.

To process the existing production job locally, point `.env.local` to the same PostgreSQL database. If the job is cancelled, open its report and select **Resume**. Start the worker from the project folder and keep the terminal open while it processes the saved queue. The admin report shows its progress. The worker waits when there are no eligible jobs, and Ctrl+C asks it to exit after the current slice.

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
