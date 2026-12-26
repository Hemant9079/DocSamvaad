import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { database } from './db';

export const DEV_TRUSTED_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];

function createAuth() {
  const isDev = process.env.NODE_ENV !== 'production';
  return betterAuth({
    appName: 'DocSamvaad',
    database: database(),
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    ...(isDev ? { trustedOrigins: DEV_TRUSTED_ORIGINS } : {}),
    user: { deleteUser: { enabled: true } },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === '/delete-user' && (typeof ctx.body?.password !== 'string' || !ctx.body.password)) {
          throw new APIError('BAD_REQUEST', { message: 'Enter your current password to delete your account.' });
        }
      }),
    },
    emailAndPassword: { enabled: true },
    session: {
      expiresIn: 60 * 60 * 4, // 4 hours instead of Better Auth's 7-day default
      updateAge: 60 * 30,
      disableSessionRefresh: true,
    },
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
