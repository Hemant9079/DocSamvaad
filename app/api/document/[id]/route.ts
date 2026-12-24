import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { privateRoute, RequestError } from '@/lib/private-route';
import { isUuid, safeFileSlug } from '@/lib/study';

type Context = { params: Promise<{ id: string }> };

async function documentId(context: Context) {
  const { id } = await context.params;
  if (!isUuid(id)) throw new RequestError('Document not found.', 404);
  return id;
}

export function GET(request: NextRequest, context: Context) {
  return privateRoute(request, async (userId) => {
    const result = await database().query<{ name: string; pdf: Buffer }>(
      'SELECT name, pdf FROM study_document WHERE id = $1 AND user_id = $2 AND pdf IS NOT NULL',
      [await documentId(context), userId],
    );
    const document = result.rows[0];
    if (!document) throw new RequestError('Document not found.', 404);
    return new Response(new Uint8Array(document.pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${safeFileSlug(document.name)}.pdf"`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });
}

export function PATCH(request: NextRequest, context: Context) {
  return privateRoute(request, async (userId) => {
    const id = await documentId(context);
    const payload = await request.json().catch(() => null) as { name?: unknown } | null;
    const name = typeof payload?.name === 'string' ? payload.name.trim().slice(0, 250) : '';
    if (!name) throw new RequestError('Enter a document name.', 400);
    const updated = await database().query<{ id: string; name: string }>(
      'UPDATE study_document SET name = $3 WHERE id = $1 AND user_id = $2 RETURNING id, name',
      [id, userId, name],
    );
    if (!updated.rows[0]) throw new RequestError('Document not found.', 404);
    return Response.json(updated.rows[0]);
  });
}

export function DELETE(request: NextRequest, context: Context) {
  return privateRoute(request, async (userId) => {
    const result = await database().query(
      'DELETE FROM study_document WHERE id = $1 AND user_id = $2',
      [await documentId(context), userId],
    );
    if (!result.rowCount) throw new RequestError('Document not found.', 404);
    return new Response(null, { status: 204 });
  });
}
