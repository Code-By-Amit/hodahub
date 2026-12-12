import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { storageResult, SyncError } from './config.js';

export async function measureStorage(config, connection = db) {
  try {
    const result = await connection.execute(sql`
      SELECT sum(pg_database_size(datname))::text AS bytes, count(*)::int AS databases
      FROM pg_database
    `);
    const row = result.rows[0];
    if (row.databases < 1) throw new Error('No measurable databases');
    return { ...storageResult(Number(row.bytes), config), databases: row.databases };
  } catch {
    throw new SyncError('PostgreSQL storage could not be measured reliably. Sync paused until measurements are available.', 503);
  }
}
