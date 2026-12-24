import type { NextRequest } from 'next/server';
import { tailorLatexResume } from '@/lib/gemini';
import { buildLineDiff, isLatexFontSize } from '@/lib/latex';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 60;

export function POST(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    await enforceRateLimit(userId, { bucket: 'resume-latex', limit: 8, windowSeconds: 600 });
    if (Number(request.headers.get('content-length')) > 120_000) {
      throw new RequestError('Input is too large.', 413);
    }

    const raw = await request.text();
    if (raw.length > 120_000) throw new RequestError('Input is too large.', 413);

    let payload: {
      source?: unknown;
      mode?: unknown;
      selectedKeywords?: unknown;
      description?: unknown;
      fontSize?: unknown;
    } | null;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new RequestError('Submit valid LaTeX tailoring data.', 400);
    }

    const source = typeof payload?.source === 'string' ? payload.source.trim() : '';
    if (!source) throw new RequestError('Provide your resume text or .tex file first.', 400);

    const mode = payload?.mode === 'preserve' ? 'preserve' : 'template';
    const fontSize = isLatexFontSize(payload?.fontSize) ? payload.fontSize : '10pt';
    const description = typeof payload?.description === 'string' ? payload.description.slice(0, 8_000) : '';

    const keywords = Array.isArray(payload?.selectedKeywords)
      ? [...new Set(
        payload.selectedKeywords
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter((item) => item.length > 0 && item.length <= 60),
      )].slice(0, 25)
      : [];

    if (!keywords.length) {
      throw new RequestError('Select at least one missing skill or keyword you actually know.', 400);
    }

    try {
      const result = await tailorLatexResume({
        source,
        mode,
        selectedKeywords: keywords,
        description,
        fontSize,
      });
      const diff = mode === 'preserve' ? buildLineDiff(source, result.latex) : [];
      return Response.json({ ...result, diff });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not regenerate your LaTeX CV.';
      throw new RequestError(message, message.startsWith('Set GEMINI_') ? 503 : 502);
    }
  });
}
