import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { runResumeAssistant } from '@/lib/gemini';
import type { AssistantHistoryMessage, AssistantRagSource } from '@/lib/gemini';
import { extractPdfMetrics } from '@/lib/pdf-style';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';
import { normalizeResumeStyle, validateStructuredResume } from '@/lib/resume-document';
import type { ResumeStyle } from '@/lib/resume-document';
import { MAX_PDF_BYTES } from '@/lib/study';
import { searchAllDocuments, searchSavedHistory } from '@/lib/workspace-db';

export const runtime = 'nodejs';
export const maxDuration = 60;

const RAG_INTENT_RE = /\b(pdf|notes?|docs?|document|report|certificate|handbook|faq|history|saved|previous|older|uploaded|attached|notebook|library|search|find|lookup|look\s+up|from\s+my|based\s+on|pull\s+from|copy\s+from|what\s+does|according\s+to)\b/i;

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

    const cleanNames = (value: unknown) => (
      Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string').map((item) => item.slice(0, 120)).slice(0, 20)
        : []
    );

    const shouldRunRag = payload?.useRag === true || (payload?.useRag !== false && RAG_INTENT_RE.test(instruction));
    let ragSources: AssistantRagSource[] = [];
    if (shouldRunRag) {
      const [docRes, histRes] = await Promise.allSettled([
        searchAllDocuments(userId, instruction, 5),
        searchSavedHistory(userId, instruction, 4),
      ]);
      if (docRes.status === 'fulfilled') {
        for (const c of docRes.value) {
          ragSources.push({
            kind: 'pdf',
            label: `${c.document} · p.${c.page}`,
            excerpt: c.excerpt.slice(0, 600),
            documentId: c.documentId,
            page: c.page,
          });
        }
      }
      if (histRes.status === 'fulfilled') {
        for (const h of histRes.value) {
          ragSources.push({
            kind: 'history',
            label: `${h.title} (${h.kind === 'resume' ? 'Saved CV' : 'Saved Note'})`,
            excerpt: h.excerpt.slice(0, 600),
          });
        }
      }
    }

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
          hasSavedResume: payload?.workspaceSummary?.hasSavedResume === true,
        },
        pdfBytes,
        pdfLinks: metrics?.links ?? [],
        ragSources,
      });

      return Response.json({
        ...result,
        sources: ragSources,
        ...(metrics?.style && result.updatedResume && !resumeData ? { detectedStyle: metrics.style } : {}),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI Assistant failed. Please try again.';
      throw new RequestError(message, message.startsWith('Set GEMINI_') ? 503 : 502);
    }
  });
}
