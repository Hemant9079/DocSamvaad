import type { NextRequest } from 'next/server';
import { extractText, getDocumentProxy } from 'unpdf';
import { database } from '@/lib/db';
import { fillScannedPages } from '@/lib/ocr';
import { privateRoute, RequestError } from '@/lib/private-route';
import { sampleFaq, sampleNotes } from '@/lib/samples';
import { isChatSection, MAX_PDF_BYTES } from '@/lib/study';
import { saveDocument } from '@/lib/workspace-db';

export const runtime = 'nodejs';
export const maxDuration = 120;

async function readPdf(file: File) {
  if (file.size > MAX_PDF_BYTES) throw new RequestError('Choose a PDF up to 4 MB.', 413);
  const pdfBytes = Buffer.from(await file.arrayBuffer());
  if (!pdfBytes.subarray(0, 1024).includes('%PDF-')) throw new RequestError('This file does not look like a PDF.', 422);
  let pages: string[];
  try {
    const pdf = await getDocumentProxy(new Uint8Array(pdfBytes), { stopAtErrors: true });
    try {
      if (pdf.numPages > 250) throw new RequestError('Split the PDF into files of 250 pages or fewer.', 422);
      ({ text: pages } = await extractText(pdf, { mergePages: false }));
    } finally {
      await pdf.loadingTask.destroy();
    }
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError('Could not read this PDF. Check that it opens and is not password protected.', 422);
  }

  pages = await fillScannedPages(pdfBytes, pages);
  if (!pages.some((page) => page.trim())) {
    throw new RequestError('No readable text was found. Use a searchable PDF or configure the OCR service.', 422);
  }
  if (pages.reduce((total, page) => total + page.length, 0) > 200_000) {
    throw new RequestError('The PDF contains too much text. Split it into smaller files.', 422);
  }
  return { pdfBytes, pages };
}

export function POST(request: NextRequest) {
  return privateRoute(request, async (userId) => {
    if (Number(request.headers.get('content-length')) > MAX_PDF_BYTES + 8192) throw new RequestError('Choose a PDF up to 4 MB.', 413);
    const form = await request.formData().catch(() => null);
    const workspace = form?.get('workspace');
    if (!isChatSection(workspace) && workspace !== 'resume') throw new RequestError('Choose a workspace.', 400);
    if (isChatSection(workspace) && form?.get('sample') === 'true') {
      const sample = workspace === 'notes' ? sampleNotes : sampleFaq;
      return Response.json(await saveDocument({
        userId, workspace, name: sample.name, pages: sample.pages, pdf: null, sampleId: sample.id,
      }), { status: 201 });
    }
    const file = form?.get('pdf');
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.pdf')) throw new RequestError('Choose a PDF file.', 400);
    const { pdfBytes, pages } = await readPdf(file);
    if (workspace === 'resume') {
      const name = file.name.slice(0, 250);
      const text = pages.join('\n').slice(0, 50_000);
      await database().query(
        `INSERT INTO resume_upload (user_id, name, text, pdf) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id) DO UPDATE SET name = excluded.name, text = excluded.text, pdf = excluded.pdf`,
        [userId, name, text, pdfBytes],
      );
      return Response.json({ name, text });
    }
    return Response.json(await saveDocument({
      userId, workspace, name: file.name.slice(0, 250), pages, pdf: pdfBytes, sampleId: null,
    }), { status: 201 });
  });
}
