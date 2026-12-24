import type { NextRequest } from 'next/server';
import { reviewResume } from '@/lib/gemini';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 60;

export function POST(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    await enforceRateLimit(userId, { bucket: 'resume-ai', limit: 8, windowSeconds: 600 });
    if (Number(request.headers.get('content-length')) > 85_000) throw new RequestError('Input is too large.', 413);
    const raw = await request.text();
    if (raw.length > 85_000) throw new RequestError('Input is too large.', 413);
    let payload: { resume?: unknown; description?: unknown } | null;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new RequestError('Submit valid resume and job description text.', 400);
    }
    const resume = typeof payload?.resume === 'string' ? payload.resume.trim() : '';
    const description = typeof payload?.description === 'string' ? payload.description.trim() : '';
    if (!resume || !description) {
      throw new RequestError('Provide both your resume and a job description.', 400);
    }
    try {
      return Response.json(await reviewResume(resume.slice(0, 50_000), description.slice(0, 25_000)));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not review your resume.';
      throw new RequestError(message, message.startsWith('Set GEMINI_') ? 503 : 502);
    }
  });
}
