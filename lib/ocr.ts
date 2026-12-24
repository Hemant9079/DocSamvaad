import { RequestError } from './private-route';
import type { OcrReport } from './study';

export type OcrResult = { pages: string[] } & OcrReport;

export async function fillScannedPages(pdf: Buffer, pages: string[]): Promise<OcrResult> {
  const missing = pages.flatMap((text, index) => text.trim() ? [] : [index + 1]);
  if (!missing.length) {
    return { pages, ocrPages: [], skippedPages: [], ocrUnavailable: false };
  }

  const url = process.env.OCR_SERVICE_URL?.trim();
  const token = process.env.OCR_SERVICE_TOKEN?.trim();
  if (!url || !token) {
    return { pages, ocrPages: [], skippedPages: missing, ocrUnavailable: true };
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/pdf',
        authorization: 'Bearer ' + token,
        'x-ocr-pages': missing.join(','),
      },
      body: new Uint8Array(pdf),
      signal: AbortSignal.timeout(55_000),
    });
    if (!response.ok) {
      if (response.status === 422) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new RequestError(result.error ?? 'The scanned pages could not be read.', 422);
      }
      throw new RequestError('The OCR service is unavailable. Try again shortly.', 502);
    }

    const result = await response.json() as { pages?: { page?: unknown; text?: unknown }[] };
    const remaining = new Set(missing);
    const combined = pages.slice();
    const ocrPages: number[] = [];
    const emptyAfterOcr: number[] = [];
    if (!Array.isArray(result.pages)) throw new Error('Missing OCR pages');
    for (const entry of result.pages) {
      if (typeof entry.page !== 'number' || !remaining.delete(entry.page) || typeof entry.text !== 'string') {
        throw new Error('Invalid OCR page');
      }
      combined[entry.page - 1] = entry.text;
      if (entry.text.trim()) ocrPages.push(entry.page);
      else emptyAfterOcr.push(entry.page);
    }
    if (remaining.size) throw new Error('Incomplete OCR result');
    return {
      pages: combined,
      ocrPages: ocrPages.sort((a, b) => a - b),
      skippedPages: emptyAfterOcr.sort((a, b) => a - b),
      ocrUnavailable: false,
    };
  } catch (error) {
    if (pages.some((page) => page.trim())) {
      console.warn('PDF OCR failed for pages without a text layer');
      return { pages, ocrPages: [], skippedPages: missing, ocrUnavailable: true };
    }
    if (error instanceof RequestError) throw error;
    throw new RequestError('The OCR service is unavailable. Try again shortly.', 502);
  }
}
