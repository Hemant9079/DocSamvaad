import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { privateRoute, RequestError } from '@/lib/private-route';
import { isUuid } from '@/lib/study';

type Context = { params: Promise<{ id: string }> };

export function DELETE(request: NextRequest, context: Context) {
  return privateRoute(request, async (userId) => {
    const { id } = await context.params;
    if (!isUuid(id)) throw new RequestError('Study set not found.', 404);
    const result = await database().query(
      'DELETE FROM study_deck WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    if (!result.rowCount) throw new RequestError('Study set not found.', 404);
    return new Response(null, { status: 204 });
  });
}
