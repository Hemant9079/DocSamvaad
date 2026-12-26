import { readFile } from 'node:fs/promises';
import nextEnv from '@next/env';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import pg from 'pg';

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production');
const { DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL } = process.env;
if (!DATABASE_URL?.trim() || !BETTER_AUTH_SECRET?.trim() || !BETTER_AUTH_URL?.trim()) {
  throw new Error('Set DATABASE_URL, BETTER_AUTH_SECRET, and BETTER_AUTH_URL before running setup.');
}

function normalizeDatabaseUrl(raw) {
  try {
    const url = new URL(raw);
    const mode = url.searchParams.get('sslmode');
    if (
      !url.searchParams.has('uselibpqcompat') &&
      (mode === 'prefer' || mode === 'require' || mode === 'verify-ca')
    ) {
      url.searchParams.set('sslmode', 'verify-full');
      return url.toString();
    }
  } catch {
    // Keep original connection string if not a standard URL.
  }
  return raw;
}

const pool = new pg.Pool({ connectionString: normalizeDatabaseUrl(DATABASE_URL) });
try {
  const auth = betterAuth({
    database: pool,
    secret: BETTER_AUTH_SECRET,
    baseURL: BETTER_AUTH_URL,
    emailAndPassword: { enabled: true },
    rateLimit: { enabled: true, storage: 'database' },
  });
  const migration = await getMigrations(auth.options);
  await migration.runMigrations();
  const schema = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  await pool.query(schema);
  await pool.query(await readFile(new URL('../db/resume-feedback.sql', import.meta.url), 'utf8'));
  console.log('DocSamvaad database is ready.');
} finally {
  await pool.end();
}
