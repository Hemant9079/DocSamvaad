import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { runResumeAssistant } from '@/lib/gemini';
import type { AssistantHistoryMessage } from '@/lib/gemini';
import { extractPdfMetrics } from '@/lib/pdf-style';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';
import { normalizeResumeStyle, validateStructuredResume } from '@/lib/resume-document';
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
    await enforceRateLimit(userId, { bucket: 'ai-assistant', limit: 24, windowSeconds: 600 });
    if (Number(request.headers.get('content-length')) > 160_000) {
      throw new RequestError('Assistant request is too large.', 413);
    }

    const raw = await request.text();
    if (raw.length > 160_000) throw new RequestError('Assistant request is too large.', 413);

    let payload: {
      instruction?: unknown;
      activeSection?: unknown;
      messages?: unknown;
      resumeData?: unknown;
      latexSource?: unknown;
      latexMode?: unknown;
      plainResume?: unknown;
      jobDescription?: unknown;
      cvFileName?: unknown;
      style?: Partial<ResumeStyle> | null;
      workspaceSummary?: {
        notesDocs?: unknown;
        faqDocs?: unknown;
        hasSavedResume?: unknown;
      } | null;
      useUploadedPdf?: unknown;
    } | null;

    try {
      payload = JSON.parse(raw);
    } catch {
      throw new RequestError('Submit valid JSON to the assistant.', 400);
    }

    const instruction = typeof payload?.instruction === 'string' ? payload.instruction.trim().slice(0, 2_500) : '';
    if (!instruction) throw new RequestError('Type what you want the assistant to do.', 400);

    const activeSection = typeof payload?.activeSection === 'string' ? payload.activeSection.slice(0, 30) : 'resume';
    const messages: AssistantHistoryMessage[] = Array.isArray(payload?.messages)
      ? payload.messages
        .filter((m): m is { role: 'user' | 'assistant'; text: string } => (
          Boolean(m) && typeof m === 'object'
          && ((m as { role?: unknown }).role === 'user' || (m as { role?: unknown }).role === 'assistant')
          && typeof (m as { text?: unknown }).text === 'string'
        ))
        .slice(-8)
        .map((m) => ({ role: m.role, text: m.text.slice(0, 800) }))
      : [];

    const resumeData = payload?.resumeData ? validateStructuredResume(payload.resumeData) : null;
    const latexSource = typeof payload?.latexSource === 'string' ? payload.latexSource.slice(0, 80_000) : '';
    const latexMode = payload?.latexMode === 'preserve' ? 'preserve' : payload?.latexMode === 'template' ? 'template' : null;
    const plainResume = typeof payload?.plainResume === 'string' ? payload.plainResume.slice(0, 30_000) : '';
    const jobDescription = typeof payload?.jobDescription === 'string' ? payload.jobDescription.slice(0, 8_000) : '';
    const cvFileName = typeof payload?.cvFileName === 'string' ? payload.cvFileName.trim().slice(0, 140) : 'tailored-resume';
    const style = normalizeResumeStyle(payload?.style);

    const pdfBytes = (!resumeData && latexMode !== 'preserve' && payload?.useUploadedPdf === true)
      ? await loadSavedResumePdf(userId)
      : undefined;
    const metrics = pdfBytes ? await extractPdfMetrics(pdfBytes) : undefined;

    const cleanNames = (value: unknown) => (
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string').map((item) => item.slice(0, 120)).slice(0, 20)
        : []
    );

    try {
      const result = await runResumeAssistant({
        instruction,
        activeSection,
        messages,
        resumeData,
        latexSource,
        latexMode,
        plainResume,
        jobDescription,
        cvFileName,
        style,
        workspaceSummary: {
          notesDocs: cleanNames(payload?.workspaceSummary?.notesDocs),
          faqDocs: cleanNames(payload?.workspaceSummary?.faqDocs),
          hasSavedResume: payload?.workspaceSummary?.hasSavedResume === true,
        },
        pdfBytes,
        pdfLinks: metrics?.links ?? [],
      });

      return Response.json({
        ...result,
        ...(metrics?.style && result.updatedResume && !resumeData ? { detectedStyle: metrics.style } : {}),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI Assistant failed. Please try again.';
      throw new RequestError(message, message.startsWith('Set GEMINI_') ? 503 : 502);
    }
  });
}
