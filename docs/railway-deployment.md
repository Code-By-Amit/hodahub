# HodaHub on Railway

Use the existing Supabase PostgreSQL database, Redis service, Cloudinary account and HodaHub credentials. Switching the application host does not require a database migration.

## Web service

In Railway's production environment, add the `Code-By-Amit/hodahub` GitHub repository from `main`. Name the service `hodahub` for the reference variables below.

| Setting | Value |
| --- | --- |
| Builder | Railpack |
| Build command | `npm run build` |
| Start command | `npm run start -- --hostname 0.0.0.0` |
| Node version variable | `RAILPACK_NODE_VERSION=24` |
| Port variable | `PORT=3000` |
| Region | Prefer the region closest to customers and the database (Singapore is a starting point for India) |
| Healthcheck path | `/` |
| Serverless sleep | Disabled for the production storefront |
| Replicas | 1 initially |

Copy the existing HodaHub production environment variables into the service's Variables tab before building. Supply the final public URL `https://www.hodahub.in`, the existing database URL and JWT keys, Redis, `CRON_SECRET`, payment, courier, OTP, email, Google and Cloudinary credentials. The existing `prod-ca-2021.crt` file is automatically read from the project root. `DATABASE_SSL_CA` and `DATABASE_SSL_CA_FILE` are optional overrides.

Set these additional variables on Railway:

```dotenv
NEXT_PUBLIC_IMAGE_OPTIMIZATION_MODE=hybrid
PRODUCT_SYNC_CHAIN_WORKERS=true
PRODUCT_SYNC_EXTERNAL_WORKER=false
```

The hybrid mode is also detected automatically on Railway. Cloudinary images use the existing responsive transformations directly. Allowed supplier and local images use the built-in Next.js image optimiser. It produces WebP when the browser supports it, caches responses for at least one day, caps image disk cache at 512 MB and rejects unexpected remote redirects. An image that fails optimisation falls back to its original URL. Unlisted image origins stay direct. The default mode on Vercel keeps the existing direct loader. Set `NEXT_PUBLIC_IMAGE_OPTIMIZATION_MODE=direct` and rebuild if needed.

Railway's filesystem cache is ephemeral between deployments. If cache reuse across deployments is needed, an optional volume can be mounted at `/app/.next/cache/images` after verifying the working directory. Monitor disk usage and note that mounting a volume can cause brief deployment downtime. No volume is required initially.

Generate a Railway public domain and verify the application there before changing HodaHub's DNS. Add the existing `www.hodahub.in` custom domain and follow Railway's displayed DNS records. Keep the root domain redirect/canonical domain working. Google and Razorpay can retain their existing final-domain endpoints, including `/api/auth/google/callback` and `/api/payment/webhook`.

## Scheduled jobs

Railway does not use Vercel's cron configuration. Add scheduled services in the same production environment, using the same repository. For each, use a custom build command `node --version` since the command does not need a Next.js build. Railpack still installs dependencies. Supply `RAILPACK_NODE_VERSION=24`, shared `CRON_SECRET` and the web service's private URL:

```dotenv
CRON_SECRET=${{hodahub.CRON_SECRET}}
MAINTENANCE_BASE_URL=http://${{hodahub.RAILWAY_PRIVATE_DOMAIN}}:3000
```

Use the exact name of the web service in both references. Each scheduled service requires only its scheduler variables, no additional database connection or public domain.

| Service | Start command | Cron schedule (UTC) |
| --- | --- | --- |
| Abandoned order cleanup | `npm run maintenance -- cleanup` | `*/5 * * * *` |
| Delhivery tracking | `npm run maintenance -- tracking` | `0 12 * * *` |
| Product-sync recovery | `npm run maintenance -- product-sync` | `*/5 * * * *` |

The product-sync recovery service continues pending work, using the existing database lease. It does not create a new import. The web app also chains completed processing slices through Railway's private network. Stop the Vercel scheduled jobs once Railway's scheduler is verified to avoid duplicate maintenance calls.

## Optional dedicated product-sync worker

For sustained large catalog imports, add a persistent service from the same repository and use `npm run product-sync:worker` as its start command. Its custom build command can also be `node --version`. Copy the HodaHub `DATABASE_URL` and TLS configuration, any existing product-sync settings, and the Cloudinary credentials when using image copy mode. This service needs no public domain or `PORT`. It uses the existing database checkpoints and leases.

After the worker is running, set `PRODUCT_SYNC_EXTERNAL_WORKER=true` on the web service. The admin page will continue to show progress while the dedicated worker processes queued jobs. The separate product-sync recovery cron is unnecessary with this worker. Do not use `--start` on the service's start command, since new imports should be initiated from the admin confirmation flow.

## Verification before switching DNS

- Confirm that the web app builds and the production server responds on its assigned port.
- Check Cloudinary and supplier images on desktop/mobile, including `/_next/image` responses for permitted supplier images.
- Check login, cart, checkout, payment webhook configuration, and shipment tracking on the intended production domain.
- Inspect the first scheduled execution logs and confirm each cron returns a successful response.
- Initiate product imports through admin only when ready, and confirm progress persists across refreshes.

Railway references: [GitHub deployment](https://docs.railway.com/quick-start), [variables](https://docs.railway.com/variables), [cron jobs](https://docs.railway.com/cron-jobs), [private networking](https://docs.railway.com/networking/private-networking/how-it-works).
