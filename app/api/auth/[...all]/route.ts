import { toNextJsHandler } from 'better-auth/next-js';
import { auth, authConfigured } from '@/lib/auth';

function unavailable() {
  return Response.json({ error: 'Authentication is not configured.' }, { status: 503 });
}

export function GET(request: Request) {
  return authConfigured() ? toNextJsHandler(auth()).GET(request) : unavailable();
}

export function POST(request: Request) {
  return authConfigured() ? toNextJsHandler(auth()).POST(request) : unavailable();
}
