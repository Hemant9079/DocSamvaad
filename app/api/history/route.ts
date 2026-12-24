import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';
import { isSavedItemKind } from '@/lib/study';
import type { SavedItem, SavedItemMetadata } from '@/lib/study';

export const runtime = 'nodejs';

const MAX_ITEMS_PER_USER = 150;
const MAX_CONTENT_LENGTH = 80_000;

export function GET(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    const [items, turns, decks] = await Promise.all([
      database().query<SavedItem>(
        `SELECT id, kind, title, content, metadata, created_at AS "createdAt"
         FROM saved_item
         WHERE user_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT 100`,
        [userId],
      ),
      database().query<{ id: string; workspace: 'notes' | 'faq'; question: string; mode: string; createdAt: string }>(
        `SELECT id, workspace, question, COALESCE(answer->>'mode', 'excerpts') AS mode, created_at AS "createdAt"
         FROM study_turn
         WHERE user_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT 40`,
        [userId],
      ),
      database().query<{ id: string; workspace: 'notes' | 'faq'; kind: string; title: string; count: number; createdAt: string }>(
        `SELECT id, workspace, kind, title, jsonb_array_length(items) AS count, created_at AS "createdAt"
         FROM study_deck
         WHERE user_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT 30`,
        [userId],
      ),
    ]);

    return Response.json({
      items: items.rows,
      turns: turns.rows,
      decks: decks.rows,
    });
  });
}

export function POST(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    await enforceRateLimit(userId, { bucket: 'history-write', limit: 30, windowSeconds: 600 });
    if (Number(request.headers.get('content-length')) > 180_000) {
      throw new RequestError('Item is too large to save.', 413);
    }

    const raw = await request.text();
    if (raw.length > 180_000) throw new RequestError('Item is too large to save.', 413);

    let payload: { kind?: unknown; title?: unknown; content?: unknown; metadata?: unknown } | null;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new RequestError('Submit valid saved item JSON.', 400);
    }

    if (!isSavedItemKind(payload?.kind)) {
      throw new RequestError('Choose resume or note.', 400);
    }
    const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 140) : '';
    const content = typeof payload.content === 'string' ? payload.content.trim() : '';
    if (!title) throw new RequestError('Enter a title before saving.', 400);
    if (!content) throw new RequestError('Content cannot be empty.', 400);
    if (content.length > MAX_CONTENT_LENGTH) throw new RequestError('Content is too large to save.', 413);

    const metadata: SavedItemMetadata = payload.metadata && typeof payload.metadata === 'object' && !Array.isArray(payload.metadata)
      ? payload.metadata as SavedItemMetadata
      : {};

    const countResult = await database().query<{ count: string }>(
      'SELECT count(*)::text AS count FROM saved_item WHERE user_id = $1',
      [userId],
    );
    if (Number(countResult.rows[0]?.count ?? 0) >= MAX_ITEMS_PER_USER) {
      throw new RequestError('History limit reached (150 items). Delete old items to save new ones.', 409);
    }

    const stored = await database().query<SavedItem>(
      `INSERT INTO saved_item (id, user_id, kind, title, content, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, kind, title, content, metadata, created_at AS "createdAt"`,
      [crypto.randomUUID(), userId, payload.kind, title, content, JSON.stringify(metadata)],
    );
    return Response.json(stored.rows[0], { status: 201 });
  });
}
