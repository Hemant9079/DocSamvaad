import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';
import { isUuid } from '@/lib/study';
import type { SavedItem } from '@/lib/study';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

export function PATCH(request: NextRequest, context: Context) {
  return privateRoute(request, async (userId) => {
    await enforceRateLimit(userId, { bucket: 'history-write', limit: 30, windowSeconds: 600 });
    const { id } = await context.params;
    if (!isUuid(id)) throw new RequestError('Saved item not found.', 404);

    if (Number(request.headers.get('content-length')) > 100_000) {
      throw new RequestError('Update is too large.', 413);
    }
    const raw = await request.text();
    if (raw.length > 100_000) throw new RequestError('Update is too large.', 413);

    let payload: { title?: unknown; content?: unknown } | null;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new RequestError('Submit valid JSON.', 400);
    }
    const title = typeof payload?.title === 'string' ? payload.title.trim().slice(0, 140) : '';
    if (!title) throw new RequestError('Enter a name or title.', 400);

    if (typeof payload?.content === 'string') {
      const content = payload.content.trim().slice(0, 80_000);
      if (!content) throw new RequestError('Content cannot be empty.', 400);
      const updated = await database().query<SavedItem>(
        `UPDATE saved_item
         SET title = $3, content = $4
         WHERE id = $1 AND user_id = $2
         RETURNING id, kind, title, content, metadata, created_at AS "createdAt"`,
        [id, userId, title, content],
      );
      if (!updated.rows[0]) throw new RequestError('Saved item not found.', 404);
      return Response.json(updated.rows[0]);
    }

    const updated = await database().query<SavedItem>(
      `UPDATE saved_item
       SET title = $3
       WHERE id = $1 AND user_id = $2
       RETURNING id, kind, title, content, metadata, created_at AS "createdAt"`,
      [id, userId, title],
    );
    if (!updated.rows[0]) throw new RequestError('Saved item not found.', 404);
    return Response.json(updated.rows[0]);
  });
}

export function DELETE(request: NextRequest, context: Context) {
  return privateRoute(request, async (userId) => {
    const { id } = await context.params;
    if (!isUuid(id)) throw new RequestError('Saved item not found.', 404);
    const result = await database().query(
      'DELETE FROM saved_item WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    if (!result.rowCount) throw new RequestError('Saved item not found.', 404);
    return new Response(null, { status: 204 });
  });
}
