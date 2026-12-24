import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { answerFrom } from '@/lib/gemini';
import { privateRoute, RequestError } from '@/lib/private-route';
import { isChatSection } from '@/lib/study';
import type { SavedTurn } from '@/lib/study';
import { documentSources, workspaceFor } from '@/lib/workspace-db';

export const runtime = 'nodejs';
export const maxDuration = 60;

function selectedWorkspace(request: NextRequest) {
  const workspace = request.nextUrl.searchParams.get('workspace');
  if (!isChatSection(workspace)) throw new RequestError('Choose a notes or FAQ workspace.', 400);
  return workspace;
}

export function GET(request: NextRequest) {
  return privateRoute(request, async (userId) => Response.json(await workspaceFor(userId, selectedWorkspace(request))));
}

export function POST(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    const workspace = selectedWorkspace(request);
    if (Number(request.headers.get('content-length')) > 8500) throw new RequestError('Question is too long.', 413);
    let payload: { question?: unknown } | null;
    try {
      const text = await request.text();
      if (text.length > 8500) throw new RequestError('Question is too long.', 413);
      payload = JSON.parse(text);
    } catch (error) {
      if (error instanceof RequestError) throw error;
      throw new RequestError('Submit a valid question.', 400);
    }
    const question = typeof payload?.question === 'string' ? payload.question.trim() : '';
    if (!question || question.length > 700) throw new RequestError('Enter a question up to 700 characters.', 400);
    const citations = await documentSources(userId, workspace, question);
    const answer = await answerFrom(question, citations);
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
