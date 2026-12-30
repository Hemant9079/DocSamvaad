import type { NextRequest } from 'next/server';
import { privateRoute, RequestError } from '@/lib/private-route';
import { applyEditProposal } from '@/lib/rate-limit';
import { isUuid } from '@/lib/study';

export function POST(request: NextRequest) {
  return privateRoute(request, async userId => {
    const body = await request.json().catch(() => null);
    if (typeof body?.proposalId !== 'string' || !isUuid(body.proposalId)) {
      throw new RequestError('A valid proposal ID is required.', 400);
    }
    await applyEditProposal(userId, body.proposalId);
    return Response.json({ applied: true });
  });
}
