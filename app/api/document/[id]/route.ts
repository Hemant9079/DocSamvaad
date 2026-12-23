import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { privateRoute, RequestError } from '@/lib/private-route';

type Context = { params: Promise<{ id: string }> };

async function documentId(context: Context) {
  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new RequestError('Document not found.', 404);
  }
  return id;
}

export function GET(request: NextRequest, context: Context) {
  return privateRoute(request, async (userId) => {
    const result = await database().query<{ pdf: Buffer }>(
      'SELECT pdf FROM study_document WHERE id = $1 AND user_id = $2 AND pdf IS NOT NULL',
      [await documentId(context), userId],
    );
    const document = result.rows[0];
    if (!document) throw new RequestError('Document not found.', 404);
    return new Response(new Uint8Array(document.pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="document.pdf"',
        'X-Content-Type-Options': 'nosniff',
      },
    });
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
