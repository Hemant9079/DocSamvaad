import type { NextRequest } from 'next/server';
import { generateStudyDeck } from '@/lib/gemini';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';
import { isChatSection, isStudyDeckKind, isUuid } from '@/lib/study';
import { sampleChunksForDeck, saveStudyDeck } from '@/lib/workspace-db';

export const runtime = 'nodejs';
export const maxDuration = 60;

export function POST(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    await enforceRateLimit(userId, { bucket: 'study', limit: 10, windowSeconds: 600 });
    const payload = await request.json().catch(() => null) as {
      workspace?: unknown;
      kind?: unknown;
      count?: unknown;
      documentIds?: unknown;
    } | null;

    const workspace = payload?.workspace;
    if (!isChatSection(workspace)) throw new RequestError('Choose a notes or FAQ workspace.', 400);
    const kind = payload?.kind;
    if (!isStudyDeckKind(kind)) throw new RequestError('Choose flashcards or quiz.', 400);

    const rawCount = typeof payload?.count === 'number' ? Math.round(payload.count) : kind === 'flashcards' ? 8 : 5;
    const count = Math.max(3, Math.min(10, rawCount));

    let documentIds: string[] | undefined;
    if (Array.isArray(payload?.documentIds) && payload.documentIds.length) {
      const valid = [...new Set(payload.documentIds.filter((id): id is string => typeof id === 'string' && isUuid(id)))];
      if (!valid.length) throw new RequestError('Invalid document selection.', 400);
      documentIds = valid;
    }

    const chunks = await sampleChunksForDeck(userId, workspace, documentIds, 12);
    if (!chunks.length) throw new RequestError('Add a document before generating study materials.', 409);

    let generated;
    try {
      generated = await generateStudyDeck(kind, chunks, count);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not generate study materials.';
      throw new RequestError(message, message.startsWith('Set GEMINI_') ? 503 : 502);
    }

    const deck = await saveStudyDeck({
      userId,
      workspace,
      kind,
      title: generated.title,
      items: generated.items,
    });
    return Response.json(deck, { status: 201 });
  });
}
