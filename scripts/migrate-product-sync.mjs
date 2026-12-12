import { readFile } from 'node:fs/promises';
import dotenv from 'dotenv';
import pg from 'pg';
import { databaseConnectionConfig } from '../src/lib/db/connection-config.js';

dotenv.config({ path: '.env.local', quiet: true });
if (!process.argv.includes('--apply')) {
  console.log('Preview: create product sync job, queue, source identity and image reuse tables. Use --apply to apply.');
  process.exit(0);
}

const client = new pg.Client({ ...databaseConnectionConfig(process.env.DATABASE_URL), connectionTimeoutMillis: 10000 });
try {
  await client.connect();
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(839104215)');
  await client.query(await readFile(new URL('../drizzle/0006_product_sync.sql', import.meta.url), 'utf8'));
  await client.query('COMMIT');
  console.log('Product synchronization schema migrated.');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Product sync migration failed:', error.code || error.name);
  process.exitCode = 1;
} finally {
  await client.end();
}
