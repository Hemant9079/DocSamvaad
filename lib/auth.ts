import { betterAuth } from 'better-auth';
import { database } from './db';

function createAuth() {
  return betterAuth({
    appName: 'DocSamvaad',
    database: database(),
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    emailAndPassword: { enabled: true },
    rateLimit: { enabled: true, storage: 'database' },
  });
}

let instance: ReturnType<typeof createAuth> | undefined;

export function authConfigured() {
  return Boolean(process.env.DATABASE_URL?.trim() &&
    process.env.BETTER_AUTH_SECRET?.trim() && process.env.BETTER_AUTH_URL?.trim());
}

export function auth() {
  if (!authConfigured()) throw new Error('Configure the database and Better Auth environment variables.');
  return instance ??= createAuth();
}

export async function getUser(headers: Headers) {
  const session = await auth().api.getSession({ headers });
  return session?.user;
}
