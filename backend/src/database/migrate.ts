import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { readEnvironment } from '../config/environment.js';
import { Database } from './database.js';

const migrationsPath = new URL('../../migrations/', import.meta.url);
const database = new Database(readEnvironment());

try {
  const files = (await readdir(migrationsPath))
    .filter((name) => /^\d+_[a-z0-9_]+\.sql$/.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!files.length) throw new Error('No database migrations found');

  const applied = await database.transaction(async (client) => {
    await client.query("SET LOCAL statement_timeout = '120000'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('bookee_nest_migrations'))");
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    const installed = await client.query<{ name: string; checksum: string }>('SELECT name, checksum FROM schema_migrations');
    const checksums = new Map(installed.rows.map((row) => [row.name, row.checksum]));
    const names: string[] = [];
    for (const file of files) {
      const sql = await readFile(new URL(file, migrationsPath), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const installedChecksum = checksums.get(file);
      if (installedChecksum) {
        if (installedChecksum !== checksum) throw new Error(`Previously applied migration was modified: ${file}`);
        continue;
      }
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [file, checksum]);
      names.push(file);
    }
    return names;
  });
  console.log(applied.length ? `Applied database migrations: ${applied.join(', ')}` : 'Database schema is up to date');
} catch (error) {
  console.error('Database migration failed', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
} finally {
  await database.onModuleDestroy();
}
