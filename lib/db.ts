import pg from 'pg';

const globalDatabase = globalThis as typeof globalThis & { docSamvaadPool?: pg.Pool };

function normalizeDatabaseUrl(raw: string): string {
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

export function database() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error('DATABASE_URL is required.');
  globalDatabase.docSamvaadPool ??= new pg.Pool({
    connectionString: normalizeDatabaseUrl(connectionString),
    max: 5,
    connectionTimeoutMillis: 5000,
  });
  return globalDatabase.docSamvaadPool;
}
