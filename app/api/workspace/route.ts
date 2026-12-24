import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { answerFrom, rewriteFollowUpQuery, streamAnswerFrom } from '@/lib/gemini';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';
import { isChatSection, isUuid } from '@/lib/study';
import type { SavedTurn } from '@/lib/study';
import { documentSources, recentTurnsFor, workspaceFor } from '@/lib/workspace-db';

export const runtime = 'nodejs';
export const maxDuration = 60;

function selectedWorkspace(request: NextRequest) {
  const workspace = request.nextUrl.searchParams.get('workspace');
  if (!isChatSection(workspace)) throw new RequestError('Choose a notes or FAQ workspace.', 400);
  return workspace;
}

function parseDocumentIds(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new RequestError('Invalid document selection.', 400);
  const filtered = [...new Set(value.filter((item): item is string => typeof item === 'string' && isUuid(item)))];
  if (filtered.length !== value.length) throw new RequestError('Invalid document selection.', 400);
  return filtered.length ? filtered.slice(0, 50) : undefined;
}

export function GET(request: NextRequest) {
  return privateRoute(request, async (userId) => Response.json(await workspaceFor(userId, selectedWorkspace(request))));
}

export function POST(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    await enforceRateLimit(userId, { bucket: 'ask', limit: 30, windowSeconds: 60 });
    const workspace = selectedWorkspace(request);
    if (Number(request.headers.get('content-length')) > 12_000) throw new RequestError('Request is too large.', 413);
    let payload: { question?: unknown; documentIds?: unknown; stream?: unknown } | null;
    try {
      const text = await request.text();
      if (text.length > 12_000) throw new RequestError('Request is too large.', 413);
      payload = JSON.parse(text);
    } catch (error) {
      if (error instanceof RequestError) throw error;
      throw new RequestError('Submit a valid question.', 400);
    }
    const question = typeof payload?.question === 'string' ? payload.question.trim() : '';
    if (!question || question.length > 700) throw new RequestError('Enter a question up to 700 characters.', 400);
    const documentIds = parseDocumentIds(payload?.documentIds);
    const history = await recentTurnsFor(userId, workspace, 3);
    const rewritten = await rewriteFollowUpQuery(question, history);
    const searchQuery = rewritten !== question ? rewritten : question;
    const rewrittenQuery = rewritten !== question ? rewritten : undefined;
    const citations = await documentSources(userId, workspace, searchQuery, documentIds);

    if (payload?.stream === true) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const send = (event: Record<string, unknown>) => {
            controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
          };
          try {
            send({ type: 'meta', citations, rewrittenQuery });
            const answer = await streamAnswerFrom(question, citations, history, rewrittenQuery, (text) => {
              send({ type: 'delta', text });
            });
            const stored = await database().query<SavedTurn>(
              'INSERT INTO study_turn (id, user_id, workspace, question, answer) VALUES ($1, $2, $3, $4, $5) RETURNING id, question, answer',
              [crypto.randomUUID(), userId, workspace, question, JSON.stringify(answer)],
            );
            send({ type: 'done', turn: stored.rows[0] });
          } catch (error) {
            console.error('Streaming workspace answer failed:', error instanceof Error ? error.name : 'Unknown');
            send({ type: 'error', error: 'Could not complete the answer. Please try again.' });
          } finally {
            controller.close();
          }
        },
      });
      return new Response(stream, {
        headers: {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    const answer = await answerFrom(question, citations, history, rewrittenQuery);
    const stored = await database().query<SavedTurn>(
      'INSERT INTO study_turn (id, user_id, workspace, question, answer) VALUES ($1, $2, $3, $4, $5) RETURNING id, question, answer',
      [crypto.randomUUID(), userId, workspace, question, JSON.stringify(answer)],
    );
    return Response.json(stored.rows[0], { status: 201 });
  });
}

export function DELETE(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    await database().query('DELETE FROM study_turn WHERE user_id = $1 AND workspace = $2', [userId, selectedWorkspace(request)]);
    return new Response(null, { status: 204 });
  });
}
