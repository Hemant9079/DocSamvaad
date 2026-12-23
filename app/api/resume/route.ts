import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { privateRoute, RequestError } from '@/lib/private-route';

export function GET(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    if (request.nextUrl.searchParams.has('pdf')) {
      const saved = await database().query<{ pdf: Buffer }>('SELECT pdf FROM resume_upload WHERE user_id = $1', [userId]);
      if (!saved.rows[0]) throw new RequestError('Resume PDF not found.', 404);
      return new Response(new Uint8Array(saved.rows[0].pdf), {
        headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="resume.pdf"', 'X-Content-Type-Options': 'nosniff' },
      });
    }
    const saved = await database().query<{ name: string; text: string }>(
      'SELECT name, text FROM resume_upload WHERE user_id = $1',
      [userId],
    );
    return Response.json(saved.rows[0] ?? null);
  });
}

export function DELETE(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    await database().query('DELETE FROM resume_upload WHERE user_id = $1', [userId]);
    return new Response(null, { status: 204 });
  });
}
