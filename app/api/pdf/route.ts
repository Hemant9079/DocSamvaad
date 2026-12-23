import { extractText, getDocumentProxy } from 'unpdf';
import { MAX_PDF_BYTES } from '@/lib/study';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const length = Number(request.headers.get('content-length'));
  if (length > MAX_PDF_BYTES + 8192) return Response.json({ error: 'Choose a PDF up to 4 MB.' }, { status: 413 });

  try {
    const form = await request.formData();
    const file = form.get('pdf');
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.pdf')) {
      return Response.json({ error: 'Choose a PDF file.' }, { status: 400 });
    }
    if (file.size > MAX_PDF_BYTES) return Response.json({ error: 'Choose a PDF up to 4 MB.' }, { status: 413 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) {
      return Response.json({ error: 'This file does not look like a PDF.' }, { status: 422 });
    }
    const pdf = await getDocumentProxy(bytes, { stopAtErrors: true });
    try {
      if (pdf.numPages > 250) return Response.json({ error: 'Split the PDF into files of 250 pages or fewer.' }, { status: 422 });
      const { text } = await extractText(pdf, { mergePages: false });
      if (!text.some((page) => page.trim())) {
        return Response.json({ error: 'No selectable text was found. Use a searchable PDF or run OCR first.' }, { status: 422 });
      }
      if (text.reduce((total, page) => total + page.length, 0) > 1_000_000) {
        return Response.json({ error: 'The PDF contains too much text. Split it into smaller files.' }, { status: 422 });
      }
      return Response.json({ pages: text });
    } finally {
      await pdf.loadingTask.destroy();
    }
  } catch {
    return Response.json({ error: 'Could not read this PDF. Check that it opens and is not password protected.' }, { status: 422 });
  }
}
