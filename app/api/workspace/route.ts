import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { answerFrom, rewriteFollowUpQuery, streamAnswerFrom } from '@/lib/gemini';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';
import { isChatSection, isHardOffTopicQuestion, isQuestionGroundedInPdf, isUuid, OFF_TOPIC_NOTES_REPLY } from '@/lib/study';
import type { Answer, SavedTurn } from '@/lib/study';
import { documentSourcesWithMeta, recentTurnsFor, workspaceFor } from '@/lib/workspace-db';

export const runtime = 'nodejs';
export const maxDuration = 60;

function selectedWorkspace(request: NextRequest) {
  const workspace = request.nextUrl.searchParams.get('workspace');
  if (!isChatSection(workspace)) throw new RequestError('Choose a valid workspace.', 400);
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

    const respondOffTopic = async (rewrittenQuery?: string) => {
      const refusal: Answer = {
        text: OFF_TOPIC_NOTES_REPLY,
        citations: [],
        mode: 'excerpts',
        ...(rewrittenQuery ? { rewrittenQuery } : {}),
      };
      const stored = await database().query<SavedTurn>(
        'INSERT INTO study_turn (id, user_id, workspace, question, answer) VALUES ($1, $2, $3, $4, $5) RETURNING id, question, answer',
        [crypto.randomUUID(), userId, workspace, question, JSON.stringify(refusal)],
      );
      if (payload?.stream === true) {
        const encoder = new TextEncoder();
        const body = [
          JSON.stringify({ type: 'meta', citations: [], rewrittenQuery }),
          JSON.stringify({ type: 'delta', text: OFF_TOPIC_NOTES_REPLY }),
          JSON.stringify({ type: 'done', turn: stored.rows[0] }),
        ].join('\n') + '\n';
        return new Response(encoder.encode(body), {
          headers: {
            'Content-Type': 'application/x-ndjson; charset=utf-8',
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
      return Response.json(stored.rows[0], { status: 201 });
    };

    // Block obvious off-topic / creative / prompt-injection questions immediately with zero AI calls.
    if (isHardOffTopicQuestion(question)) return respondOffTopic();

    const history = await recentTurnsFor(userId, workspace, 3);
    const rewritten = await rewriteFollowUpQuery(question, history);
    const searchQuery = rewritten !== question ? rewritten : question;
    const rewrittenQuery = rewritten !== question ? rewritten : undefined;
    const retrieval = await documentSourcesWithMeta(userId, workspace, searchQuery, documentIds);
    const citations = retrieval.citations;

    if (!isQuestionGroundedInPdf({
      question,
      citationCount: citations.length,
      hasVector: retrieval.hasVector,
      bestDistance: retrieval.bestDistance,
      hasLexicalMatch: retrieval.hasLexicalMatch,
    })) {
      return respondOffTopic(rewrittenQuery);
    }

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
            const name = error instanceof Error ? error.name : 'Unknown';
            console.error('Streaming workspace answer failed:', name);
            const message = error instanceof RequestError
              ? error.message
              : name === 'TimeoutError' || name === 'AbortError'
                ? 'The answer timed out. Please try again.'
                : 'Could not complete the answer right now. Please try again.';
            send({ type: 'error', error: message });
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
