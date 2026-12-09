import fs from 'node:fs/promises';
import dotenv from 'dotenv';
import pg from 'pg';
import { databaseConnectionConfig } from '../src/lib/db/connection-config.js';

dotenv.config({ path: '.env.local', quiet: true });
if (!process.argv.includes('--apply')) {
  console.log('Preview: create tracker_showcase_settings table for tracking-page recommendations. Run with --apply to migrate.');
  process.exit(0);
}
const client = new pg.Client({ ...databaseConnectionConfig(process.env.DATABASE_URL), connectionTimeoutMillis: 10000 });
try {
  await client.connect();
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(839104215)');
  await client.query(await fs.readFile(new URL('../drizzle/0005_tracker_showcase.sql', import.meta.url), 'utf8'));
  await client.query('COMMIT');
  console.log('Tracker showcase table migrated successfully.');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Migration rolled back:', error.code || error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
