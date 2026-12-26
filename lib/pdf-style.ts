import { getDocumentProxy } from 'unpdf';
import { DEFAULT_RESUME_STYLE, normalizeHexColor } from './resume-document.ts';
import type { ResumeStyle } from './resume-document.ts';

export type ExtractedPdfLink = {
  label: string;
  url: string;
};

export type ExtractedPdfMetrics = {
  style: ResumeStyle;
  links: ExtractedPdfLink[];
};

function parseColorArg(arg: unknown): string | null {
  if (typeof arg === 'string' && /^#[0-9a-fA-F]{6}$/.test(arg)) {
    return arg.toUpperCase();
  }
  return null;
}

function isChromatic(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  // Exclude pure/near black, white, and grays.
  return max - min > 24 && max > 40 && min < 235;
}

/**
 * Deterministically inspects an uploaded PDF using pdf.js (via existing `unpdf`)
 * to extract real page size (A4 vs Letter), margins, exact RGB accent/link colors,
 * font family, font sizes, and real clickable hyperlink URLs with their nearby labels.
 */
export async function extractPdfMetrics(pdfBytes: Buffer): Promise<ExtractedPdfMetrics> {
  const fallback: ExtractedPdfMetrics = { style: { ...DEFAULT_RESUME_STYLE }, links: [] };
  if (!pdfBytes.length) return fallback;

  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
  try {
    pdf = await getDocumentProxy(new Uint8Array(pdfBytes), { stopAtErrors: false });
    const page = await pdf.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    const isA4 = Math.abs(vp.width - 595.28) < 12 && Math.abs(vp.height - 841.89) < 15;
    const pageSize: ResumeStyle['pageSize'] = isA4 ? 'a4' : 'letter';

    // Text geometry & font size discovery
    const tc = await page.getTextContent();
    let minX = vp.width;
    let maxX = 0;
    let minY = vp.height;
    let maxY = 0;
    const sizeCounts = new Map<number, number>();
    let nameSize = 0;
    const textBoxes: { x0: number; x1: number; y0: number; y1: number; text: string }[] = [];

    for (const item of tc.items) {
      if (!('str' in item) || !item.str?.trim()) continue;
      const x0 = item.transform[4];
      const yBase = vp.height - item.transform[5];
      const sz = Math.hypot(item.transform[0], item.transform[1]);
      const rounded = Math.round(sz * 10) / 10;
      const text = item.str.trim();
      const x1 = x0 + (item.width || 0);
      const y0 = yBase - sz;
      const y1 = yBase;

      minX = Math.min(minX, x0);
      maxX = Math.max(maxX, x1);
      minY = Math.min(minY, y0);
      maxY = Math.max(maxY, y1);
      if (sz > nameSize && yBase < vp.height * 0.22) nameSize = sz;
      if (rounded >= 7 && rounded <= 12.5) {
        sizeCounts.set(rounded, (sizeCounts.get(rounded) ?? 0) + text.length);
      }
      textBoxes.push({ x0, x1, y0, y1, text });
    }

    const dominantBodySize = [...sizeCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
    const fontSize: ResumeStyle['fontSize'] = dominantBodySize <= 9.35 ? '9pt' : dominantBodySize >= 10.6 ? '11pt' : '10pt';

    // Header alignment: if top-left name starts near the left margin, it's left-aligned.
    const nameRun = textBoxes.find((b) => b.y1 - b.y0 >= nameSize * 0.85 && b.y1 < vp.height * 0.22);
    const headerAlign: ResumeStyle['headerAlign'] = nameRun && nameRun.x0 > minX + 45 ? 'center' : 'left';

    // Margins clamped safely to realistic resume bounds.
    const marginX = minX < vp.width ? Math.round(Math.max(24, Math.min(60, Math.min(minX, vp.width - maxX))) * 10) / 10 : 43.2;
    const marginTop = minY < vp.height ? Math.round(Math.max(20, Math.min(54, minY)) * 10) / 10 : 28.2;
    const spacing: ResumeStyle['spacing'] = pdf.numPages === 1 && maxY > vp.height * 0.82 ? 'normal' : 'compact';

    // Detect serif vs sans from creator metadata & loaded font names.
    const meta = await pdf.getMetadata().catch(() => null);
    const creator = `${(meta?.info as Record<string, unknown> | undefined)?.Creator ?? ''} ${(meta?.info as Record<string, unknown> | undefined)?.Producer ?? ''}`;
    let fontFamily: ResumeStyle['fontFamily'] = /latex|tex/i.test(creator) ? 'serif' : 'serif';
    if (!/latex|tex/i.test(creator)) {
      const styleKeys = Object.values((tc.styles ?? {}) as Record<string, { fontFamily?: string }>)
        .map((s) => s.fontFamily ?? '')
        .join(' ');
      if (/sans|helvetica|arial|calibri|roboto|inter|lato/i.test(styleKeys) && !/serif|times|georgia|garamond/i.test(styleKeys)) {
        fontFamily = 'sans';
      }
    }

    // Exact chromatic colors from PDF operator list (no guessing!)
    const ops = await page.getOperatorList();
    const colorCounts = new Map<string, number>();
    for (let i = 0; i < ops.fnArray.length; i += 1) {
      const fn = ops.fnArray[i];
      if (fn !== 58 && fn !== 59) continue; // setStrokeRGBColor / setFillRGBColor
      const hex = parseColorArg(ops.argsArray[i]?.[0]);
      if (hex && isChromatic(hex)) {
        colorCounts.set(hex, (colorCounts.get(hex) ?? 0) + 1);
      }
    }
    const rankedColors = [...colorCounts.entries()].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);
    const accentColor = rankedColors[0] ? normalizeHexColor(rankedColors[0], DEFAULT_RESUME_STYLE.accentColor) : DEFAULT_RESUME_STYLE.accentColor;
    const linkColor = rankedColors[1] ? normalizeHexColor(rankedColors[1], accentColor) : accentColor;

    // Extract real clickable hyperlinks matched to their nearest text label!
    const annots = await page.getAnnotations();
    const links: ExtractedPdfLink[] = [];
    const seen = new Set<string>();
    for (const annot of annots) {
      if (!annot.url || typeof annot.url !== 'string') continue;
      const ax0 = annot.rect[0];
      const ax1 = annot.rect[2];
      const ayTop = vp.height - annot.rect[3];
      const ayBot = vp.height - annot.rect[1];
      const overlapping = textBoxes.filter(
        (b) => b.x1 > ax0 && b.x0 < ax1 && (b.y0 + b.y1) / 2 >= ayTop && (b.y0 + b.y1) / 2 <= ayBot,
      );
      const label = overlapping.map((b) => b.text).join(' ').replace(/\s+/g, ' ').trim().slice(0, 80);
      const key = `${label}|${annot.url}`;
      if (!seen.has(key)) {
        seen.add(key);
        links.push({ label: label || annot.url, url: annot.url });
      }
    }

    return {
      style: {
        accentColor,
        linkColor,
        fontFamily,
        fontSize,
        headerAlign,
        spacing,
        pageSize,
        marginX,
        marginTop,
      },
      links: links.slice(0, 30),
    };
  } catch (err) {
    console.warn('PDF metrics extraction fell back to defaults', err instanceof Error ? err.name : 'Unknown');
    return fallback;
  } finally {
    if (pdf) await pdf.loadingTask.destroy().catch(() => {});
  }
}
