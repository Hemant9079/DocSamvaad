import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { runMeteredResumeAssistant } from '@/lib/gemini';
import type { AssistantHistoryMessage, AssistantRagSource } from '@/lib/gemini';
import { extractPdfMetrics } from '@/lib/pdf-style';
import { privateRoute, RequestError } from '@/lib/private-route';
import { dailyLimits, dailyUsage, enforceDailyLimit, enforceRateLimit } from '@/lib/rate-limit';
import { normalizeResumeStyle, validateStructuredResume } from '@/lib/resume-document';
import type { ResumeStyle } from '@/lib/resume-document';
import { MAX_PDF_BYTES } from '@/lib/study';
import { searchSavedHistory } from '@/lib/workspace-db';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Resume assistant only consults saved CVs/resumes in History — never Notes Chat PDFs.
const RAG_INTENT_RE = /\b(history|saved\s+(?:cv|cvs|resume|resumes|version|versions)|previous\s+(?:cv|resume|version)|older\s+(?:cv|resume|version)|from\s+my\s+(?:saved|history|previous|older)|pull\s+from|copy\s+from)\b/i;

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
        hasSavedResume?: unknown;
      } | null;
      useUploadedPdf?: unknown;
      useRag?: unknown;
    } | null;

    try {
      payload = JSON.parse(raw);
    } catch {
      throw new RequestError('Submit valid JSON to the assistant.', 400);
    }

    const instruction = typeof payload?.instruction === 'string' ? payload.instruction.trim() : '';
    if (instruction.length > 2_500) throw new RequestError('Please shorten the request so no instructions are cut off.', 400);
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
    if (payload?.resumeData && !resumeData) throw new RequestError('Cannot safely edit this resume structure. Check the original first.', 400);
    const latexSource = typeof payload?.latexSource === 'string' ? payload.latexSource : '';
    const latexMode = payload?.latexMode === 'preserve' ? 'preserve' : payload?.latexMode === 'template' ? 'template' : null;
    const plainResume = typeof payload?.plainResume === 'string' ? payload.plainResume : '';
    const jobDescription = typeof payload?.jobDescription === 'string' ? payload.jobDescription.slice(0, 8_000) : '';
    const cvFileName = typeof payload?.cvFileName === 'string' ? payload.cvFileName.trim().slice(0, 140) : 'tailored-resume';
    const style = normalizeResumeStyle(payload?.style);

    const pdfBytes = (!resumeData && latexMode !== 'preserve' && payload?.useUploadedPdf === true)
      ? await loadSavedResumePdf(userId)
      : undefined;
    const metrics = pdfBytes ? await extractPdfMetrics(pdfBytes) : undefined;

    const shouldRunRag = payload?.useRag === true || (payload?.useRag !== false && RAG_INTENT_RE.test(instruction));
    const ragSources: AssistantRagSource[] = [];
    if (shouldRunRag) {
      const savedResumes = await searchSavedHistory(userId, instruction, 4, 'resume').catch(() => []);
      for (const h of savedResumes) {
        ragSources.push({
          kind: 'history',
          label: `${h.title} (Saved CV)`,
          excerpt: h.excerpt.slice(0, 600),
        });
      }
    }

    try {
      const { bucket, limit: dailyLimit } = dailyLimits().edits;
      const limitMessage = `Daily AI editing limit reached (${dailyLimit}/day). Quick edits still work — your AI quota resets at midnight UTC.`;
      const result = await runMeteredResumeAssistant({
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
          notesDocs: [],
          hasSavedResume: payload?.workspaceSummary?.hasSavedResume === true,
        },
        pdfBytes,
        pdfLinks: metrics?.links ?? [],
        ragSources,
      }, async () => {
        const usage = await dailyUsage(userId);
        if (usage.limits.find(item => item.key === 'edits')?.remaining === 0) {
          throw new RequestError(limitMessage, 429);
        }
      }, () => enforceDailyLimit(userId, bucket, dailyLimit, limitMessage));

      return Response.json({
        ...result,
        sources: ragSources,
        ...(metrics?.style && result.updatedResume && !resumeData ? { detectedStyle: metrics.style } : {}),
      });
    } catch (error) {
      if (error instanceof RequestError) throw error;
      const message = error instanceof Error ? error.message : 'AI Assistant failed. Please try again.';
      throw new RequestError(message, message.startsWith('Set GEMINI_') ? 503 : 502);
    }
  });
}
