import pg from 'pg';
import { readFile } from 'node:fs/promises';

// Run only on production deployments. Preview builds must never migrate production.
if (process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'production') {
  if (!process.env.DATABASE_URL) throw new Error('Production DATABASE_URL is missing.');
  const db = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
  });
  try {
    await db.connect();
    const { rows } = await db.query("SELECT to_regclass('public.resume_versions') AS existing");
    if (!rows[0].existing) {
      await db.query(`CREATE TABLE IF NOT EXISTS public.resume_versions (
        user_id text PRIMARY KEY REFERENCES public."user"(id) ON DELETE CASCADE,
        snapshots jsonb[] NOT NULL DEFAULT '{}'
      )`);
    }
    await db.query('SELECT user_id, snapshots[1] FROM public.resume_versions LIMIT 0');
    console.log('Resume version table verified.');
    await db.query(await readFile(new URL('../db/resume-feedback.sql', import.meta.url), 'utf8'));
  } catch (error) {
    throw new Error('Resume migration failed: ' + (error.code || 'database unavailable'));
  } finally {
    await db.end();
  }
}
