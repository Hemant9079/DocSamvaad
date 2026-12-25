import type { NextRequest } from 'next/server';
import { authConfigured, DEV_TRUSTED_ORIGINS, getUser } from './auth';

export class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function privateRoute(request: NextRequest, handler: (userId: string) => Promise<Response>) {
  try {
    if (!authConfigured()) throw new RequestError('Set up authentication and the database first.', 503);
    if (request.method !== 'GET') {
      const origin = request.headers.get('origin');
      const expected = new URL(process.env.BETTER_AUTH_URL!).origin;
      const allowed = process.env.NODE_ENV !== 'production'
        ? new Set([expected, ...DEV_TRUSTED_ORIGINS])
        : new Set([expected]);
      if (!origin || !allowed.has(origin)) {
        throw new RequestError('Request origin does not match the application URL.', 403);
      }
    }
    const user = await getUser(request.headers);
    if (!user) throw new RequestError('Sign in to access your workspace.', 401);
    const response = await handler(user.id);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  } catch (error) {
    if (error instanceof RequestError) {
      return Response.json({ error: error.message }, { status: error.status, headers: { 'Cache-Control': 'no-store' } });
    }
    console.error('Workspace request failed:', error instanceof Error ? error.name : 'Unknown error');
    return Response.json({ error: 'The workspace is unavailable. Please try again.' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
