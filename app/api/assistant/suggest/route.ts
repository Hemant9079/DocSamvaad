import type { NextRequest } from 'next/server';
import { suggestAssistantPrompt } from '@/lib/gemini';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceDailyLimit, enforceRateLimit, parseDailyLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';   
export const maxDuration = 15;

export function POST(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    try {
      await enforceRateLimit(userId, { bucket: 'ai-assistant-suggest', limit: 60, windowSeconds: 600 });
    } catch (error) {
      if (error instanceof RequestError && error.status === 429) {
        return Response.json({ suggestion: '' });
      }
      throw error;
    }
    if (Number(request.headers.get('content-length')) > 4_096) {
      throw new RequestError('Suggestion request is too large.', 413);
    }
    const raw = await request.text();
    if (raw.length > 4_096) throw new RequestError('Suggestion request is too large.', 413);

    let payload: { prefix?: unknown; sections?: unknown; entries?: unknown } | null;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new RequestError('Submit valid JSON.', 400);
    }

    const prefix = typeof payload?.prefix === 'string' ? payload.prefix.slice(0, 240) : '';
    if (prefix.trim().length < 2) return Response.json({ suggestion: '' });

    const cleanList = (value: unknown, max: number) => (
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string' && !!item.trim()).map((item) => item.trim().slice(0, 60)).slice(0, max)
        : []
    );

    try {
      await enforceDailyLimit(userId, 'ai-assistant-suggest-daily', parseDailyLimit(process.env.AI_SUGGEST_DAILY_LIMIT, 120));
      const suggestion = await suggestAssistantPrompt({
        prefix,
        sections: cleanList(payload?.sections, 10),
        entries: cleanList(payload?.entries, 12),
      });
      return Response.json({ suggestion });
    } catch {
      // Never disturb typing with noisy error banners on autocomplete failures.
      return Response.json({ suggestion: '' });
    }
  });
}
