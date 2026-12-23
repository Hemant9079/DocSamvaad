import pg from 'pg';

const globalDatabase = globalThis as typeof globalThis & { docSamvaadPool?: pg.Pool };

export function database() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error('DATABASE_URL is required.');
  globalDatabase.docSamvaadPool ??= new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: 5000 });
  return globalDatabase.docSamvaadPool;
}
