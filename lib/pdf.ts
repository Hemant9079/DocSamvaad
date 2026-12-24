import { createHash } from 'node:crypto';
import { extractText, getDocumentProxy } from 'unpdf';
import { fillScannedPages } from './ocr';
import { RequestError } from './private-route';
import { MAX_PDF_BYTES, MAX_PDF_PAGES, MAX_PDF_TEXT_CHARS } from './study';
import type { OcrReport } from './study';

export function hashPdf(pdfBytes: Buffer): string {
  return createHash('sha256').update(pdfBytes).digest('hex');
}

export async function readPdfBytes(pdfBytes: Buffer): Promise<{ pages: string[]; ocr: OcrReport }> {
  if (pdfBytes.length > MAX_PDF_BYTES) throw new RequestError('Choose a PDF up to 4 MB.', 413);
  if (!pdfBytes.subarray(0, 1024).includes('%PDF-')) throw new RequestError('This file does not look like a PDF.', 422);

  let rawPages: string[];
  try {
    const pdf = await getDocumentProxy(new Uint8Array(pdfBytes), { stopAtErrors: true });
    try {
      if (pdf.numPages > MAX_PDF_PAGES) {
        throw new RequestError('Split the PDF into files of 250 pages or fewer.', 422);
      }
      ({ text: rawPages } = await extractText(pdf, { mergePages: false }));
    } finally {
      await pdf.loadingTask.destroy();
    }
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError('Could not read this PDF. Check that it opens and is not password protected.', 422);
  }

  const { pages, ocrPages, skippedPages, ocrUnavailable } = await fillScannedPages(pdfBytes, rawPages);
  if (!pages.some((page) => page.trim())) {
    throw new RequestError('No readable text was found. Use a searchable PDF or configure the OCR service.', 422);
  }
  if (pages.reduce((total, page) => total + page.length, 0) > MAX_PDF_TEXT_CHARS) {
    throw new RequestError('The PDF contains too much text. Split it into smaller files.', 422);
  }
  return { pages, ocr: { ocrPages, skippedPages, ocrUnavailable } };
}

export async function readPdfFile(file: File) {
  if (file.size > MAX_PDF_BYTES) throw new RequestError('Choose a PDF up to 4 MB.', 413);
  const pdfBytes = Buffer.from(await file.arrayBuffer());
  const { pages, ocr } = await readPdfBytes(pdfBytes);
  return { pdfBytes, pages, ocr, contentHash: hashPdf(pdfBytes) };
}
