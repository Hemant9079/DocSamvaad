import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { extractStructuredResume, tailorLatexResume } from '@/lib/gemini';
import { buildLineDiff, isLatexFontSize, latexToPlainText } from '@/lib/latex';
import { extractPdfMetrics } from '@/lib/pdf-style';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceDailyLimit, enforceRateLimit, parseDailyLimit } from '@/lib/rate-limit';
import { normalizeResumeStyle, renderResumeLatex } from '@/lib/resume-document';
import type { ResumeStyle } from '@/lib/resume-document';
import { MAX_PDF_BYTES } from '@/lib/study';

export const runtime = 'nodejs';
export const maxDuration = 60;

async function loadSavedResumePdf(userId: string): Promise<Buffer | undefined> {
  const result = await database().query<{ pdf: Buffer }>(
    'SELECT pdf FROM resume_upload WHERE user_id = $1',
    [userId],
  );
  const pdf = result.rows[0]?.pdf;
  return pdf && pdf.length <= MAX_PDF_BYTES ? pdf : undefined;
}

export function POST(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    await enforceRateLimit(userId, { bucket: 'resume-latex', limit: 12, windowSeconds: 600 });
    if (Number(request.headers.get('content-length')) > 120_000) {
      throw new RequestError('Input is too large.', 413);
    }

    const raw = await request.text();
    if (raw.length > 120_000) throw new RequestError('Input is too large.', 413);

    let payload: {
      source?: unknown;
      mode?: unknown;
      selectedKeywords?: unknown;
      skillsConfirmed?: unknown;
      description?: unknown;
      fontSize?: unknown;
      style?: Partial<ResumeStyle> | null;
      useUploadedPdf?: unknown;
    } | null;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new RequestError('Submit valid LaTeX tailoring data.', 400);
    }

    const source = typeof payload?.source === 'string' ? payload.source.trim() : '';
    const useUploadedPdf = payload?.useUploadedPdf === true;
    const pdfBytes = useUploadedPdf ? await loadSavedResumePdf(userId) : undefined;
    const structured = payload?.mode === 'structured';
    const plain = structured && source.includes('\\begin{document}') ? latexToPlainText(source) : source;
    if (!plain.trim()) throw new RequestError('Provide readable resume text so extracted facts can be checked against the original.', 400);

    const style = normalizeResumeStyle(payload?.style);
    const description = typeof payload?.description === 'string' ? payload.description.slice(0, 8_000) : '';

    const mode = payload?.mode === 'preserve' ? 'preserve' : 'template';
    const fontSize = isLatexFontSize(payload?.fontSize) ? payload.fontSize : '10pt';

    const keywords = Array.isArray(payload?.selectedKeywords)
      ? [...new Set(
        payload.selectedKeywords
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter((item) => item.length > 0 && item.length <= 60),
      )].slice(0, 25)
      : [];

    if (!structured && payload?.skillsConfirmed !== true) throw new RequestError('Confirm that you have the selected skills before adding them.', 400);
    if (!structured && !keywords.length) {
      throw new RequestError('Select at least one missing skill or keyword you actually know.', 400);
    }

    const dailyLimit = parseDailyLimit(process.env.RESUME_LATEX_DAILY_LIMIT, 10);
    await enforceDailyLimit(
      userId,
      'resume-latex-daily',
      dailyLimit,
      `Daily resume regeneration limit reached (${dailyLimit}/day). Try again after midnight UTC.`,
    );
    const metrics = pdfBytes ? await extractPdfMetrics(pdfBytes) : undefined;

    try {
      if (structured) {
        const { resumeData, detectedStyle, changesSummary } = await extractStructuredResume(plain, pdfBytes, metrics?.links ?? []);
        const resolvedStyle = normalizeResumeStyle(metrics?.style ?? detectedStyle ?? style);
        const latex = renderResumeLatex(resumeData, resolvedStyle);
        return Response.json({
          resumeData,
          style: resolvedStyle,
          latex,
          changesSummary,
          readDirectlyFromPdf: Boolean(pdfBytes?.length),
        });
      }
      const result = await tailorLatexResume({
        source,
        mode,
        selectedKeywords: keywords,
        description,
        fontSize,
        style,
        pdfBytes: mode === 'template' ? pdfBytes : undefined,
        pdfLinks: mode === 'template' ? metrics?.links : undefined,
        measuredStyle: mode === 'template' ? metrics?.style : undefined,
      });
      const diff = mode === 'preserve' ? buildLineDiff(source, result.latex) : [];
      return Response.json({ ...result, diff });
    } catch (error) {
      const fallback = structured ? 'Could not convert resume for PDF/DOCX export.' : 'Could not regenerate your LaTeX CV.';
      const message = error instanceof Error ? error.message : fallback;
      throw new RequestError(message, message.startsWith('Set GEMINI_') ? 503 : 502);
    }
  });
}
