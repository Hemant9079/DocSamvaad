import type { NextRequest } from 'next/server';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';
import { isUuid } from '@/lib/study';
import { reindexDocument } from '@/lib/workspace-db';

export const runtime = 'nodejs';
export const maxDuration = 120;

type Context = { params: Promise<{ id: string }> };

export function POST(request: NextRequest, context: Context) {
  return privateRoute(request, async (userId) => {
    await enforceRateLimit(userId, { bucket: 'reindex', limit: 15, windowSeconds: 600 });
    const { id } = await context.params;
    if (!isUuid(id)) throw new RequestError('Document not found.', 404);
    return Response.json(await reindexDocument(userId, id));
  });
}
