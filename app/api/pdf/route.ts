import type { NextRequest } from 'next/server';
import { database } from '@/lib/db';
import { readPdfFile } from '@/lib/pdf';
import { privateRoute, RequestError } from '@/lib/private-route';
import { enforceRateLimit } from '@/lib/rate-limit';
import { sampleFaq, sampleNotes } from '@/lib/samples';
import { isChatSection, MAX_PDF_BYTES } from '@/lib/study';
import { saveDocument } from '@/lib/workspace-db';

export const runtime = 'nodejs';
export const maxDuration = 120;

export function POST(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    await enforceRateLimit(userId, { bucket: 'upload', limit: 15, windowSeconds: 600 });
    if (Number(request.headers.get('content-length')) > MAX_PDF_BYTES + 8192) {
      throw new RequestError('Choose a PDF up to 4 MB.', 413);
    }
    const form = await request.formData().catch(() => null);
    const workspace = form?.get('workspace');
    if (!isChatSection(workspace) && workspace !== 'resume') throw new RequestError('Choose a workspace.', 400);
    if (isChatSection(workspace) && form?.get('sample') === 'true') {
      const sample = workspace === 'notes' ? sampleNotes : sampleFaq;
      const saved = await saveDocument({
        userId, workspace, name: sample.name, pages: sample.pages, pdf: null, sampleId: sample.id,
      });
      return Response.json(saved, { status: 201 });
    }
    const file = form?.get('pdf');
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.pdf')) {
      throw new RequestError('Choose a PDF file.', 400);
    }
    const { pdfBytes, pages, ocr, contentHash } = await readPdfFile(file);
    if (workspace === 'resume') {
      const name = file.name.slice(0, 250);
      const text = pages.join('\n').slice(0, 50_000);
      await database().query(
        `INSERT INTO resume_upload (user_id, name, text, pdf) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id) DO UPDATE SET name = excluded.name, text = excluded.text, pdf = excluded.pdf`,
        [userId, name, text, pdfBytes],
      );
      return Response.json({ name, text, ocr });
    }
    const saved = await saveDocument({
      userId, workspace, name: file.name.slice(0, 250), pages, pdf: pdfBytes, sampleId: null, contentHash,
    });
    return Response.json({ ...saved, ocr }, { status: 201 });
  });
}
