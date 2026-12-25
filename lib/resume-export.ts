import { normalizeEntryLayout, normalizeResumeStyle, numericFontSize, parseInlineBold } from './resume-document.ts';
import type { ResumeStyle, RichTextSegment, StructuredResume } from './resume-document.ts';

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function pdfNum(value: number): string {
  return value.toFixed(2).replace(/\.00$/, '');
}

const WINANSI_MAP: Record<string, number> = {
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '…': 0x85,
  '™': 0x99,
  '€': 0x80,
};

function toWinAnsiBytes(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0x20;
    if (ch in WINANSI_MAP) bytes.push(WINANSI_MAP[ch]);
    else if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      bytes.push(code);
    } else {
      bytes.push(0x20);
    }
  }
  return new Uint8Array(bytes);
}

/** Pure-ASCII WinAnsi escaping so bullets (\225) never turn into UTF-8 mojibake (Â•). */
function pdfEscape(text: string): string {
  const normalized = text.replace(/→/g, '->');
  const bytes = toWinAnsiBytes(normalized);
  let out = '';
  for (const byte of bytes) {
    if (byte === 0x5c) out += '\\\\';
    else if (byte === 0x28) out += '\\(';
    else if (byte === 0x29) out += '\\)';
    else if (byte >= 0x20 && byte <= 0x7e) out += String.fromCharCode(byte);
    else out += '\\' + byte.toString(8).padStart(3, '0');
  }
  return out;
}

/**
 * Exact Adobe Standard Type1 glyph widths (in 1/1000 em) for built-in PDF fonts
 * so inline bold/regular/link transitions have zero visible kerning gaps.
 */
const TIMES_ROMAN_W: Record<string, number> = {
  ' ': 250, '!': 333, '"': 408, '#': 500, '$': 500, '%': 833, '&': 778, "'": 180,
  '(': 333, ')': 333, '*': 500, '+': 564, ',': 250, '-': 333, '.': 250, '/': 278,
  '0': 500, '1': 500, '2': 500, '3': 500, '4': 500, '5': 500, '6': 500, '7': 500, '8': 500, '9': 500,
  ':': 278, ';': 278, '<': 564, '=': 564, '>': 564, '?': 444, '@': 921,
  A: 722, B: 667, C: 667, D: 722, E: 611, F: 556, G: 722, H: 722, I: 333, J: 389, K: 722, L: 611, M: 889,
  N: 722, O: 722, P: 556, Q: 722, R: 667, S: 556, T: 611, U: 722, V: 722, W: 944, X: 722, Y: 722, Z: 611,
  '[': 333, '\\': 278, ']': 333, '^': 469, _: 500, '`': 333,
  a: 444, b: 500, c: 444, d: 500, e: 444, f: 333, g: 500, h: 500, i: 278, j: 278, k: 500, l: 278, m: 778,
  n: 500, o: 500, p: 500, q: 500, r: 333, s: 389, t: 278, u: 500, v: 500, w: 722, x: 500, y: 500, z: 444,
  '{': 480, '|': 200, '}': 480, '~': 541,
  '•': 350, '–': 500, '—': 1000, '‘': 333, '’': 333, '“': 444, '”': 444, '…': 1000, '→': 987,
};

const TIMES_BOLD_W: Record<string, number> = {
  ' ': 250, '!': 333, '"': 555, '#': 500, '$': 500, '%': 1000, '&': 833, "'": 278,
  '(': 333, ')': 333, '*': 500, '+': 570, ',': 250, '-': 333, '.': 250, '/': 278,
  '0': 500, '1': 500, '2': 500, '3': 500, '4': 500, '5': 500, '6': 500, '7': 500, '8': 500, '9': 500,
  ':': 333, ';': 333, '<': 570, '=': 570, '>': 570, '?': 500, '@': 930,
  A: 722, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 778, I: 389, J: 500, K: 778, L: 667, M: 944,
  N: 722, O: 778, P: 611, Q: 778, R: 722, S: 556, T: 667, U: 722, V: 722, W: 1000, X: 722, Y: 722, Z: 667,
  '[': 333, '\\': 278, ']': 333, '^': 581, _: 500, '`': 333,
  a: 500, b: 556, c: 444, d: 556, e: 444, f: 333, g: 500, h: 556, i: 278, j: 333, k: 556, l: 278, m: 833,
  n: 556, o: 500, p: 556, q: 556, r: 444, s: 389, t: 333, u: 556, v: 500, w: 722, x: 500, y: 500, z: 444,
  '{': 394, '|': 220, '}': 394, '~': 520,
  '•': 350, '–': 500, '—': 1000, '‘': 333, '’': 333, '“': 500, '”': 500, '…': 1000, '→': 987,
};

const HELVETICA_W: Record<string, number> = {
  ' ': 278, '!': 278, '"': 355, '#': 556, '$': 556, '%': 889, '&': 667, "'": 191,
  '(': 333, ')': 333, '*': 389, '+': 584, ',': 278, '-': 333, '.': 278, '/': 278,
  '0': 556, '1': 556, '2': 556, '3': 556, '4': 556, '5': 556, '6': 556, '7': 556, '8': 556, '9': 556,
  ':': 278, ';': 278, '<': 584, '=': 584, '>': 584, '?': 556, '@': 1015,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833,
  N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  '[': 278, '\\': 278, ']': 278, '^': 469, _: 556, '`': 333,
  a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833,
  n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
  '{': 334, '|': 260, '}': 334, '~': 584,
  '•': 350, '–': 556, '—': 1000, '‘': 222, '’': 222, '“': 333, '”': 333, '…': 1000, '→': 987,
};

const HELVETICA_BOLD_W: Record<string, number> = {
  ' ': 278, '!': 333, '"': 474, '#': 556, '$': 556, '%': 889, '&': 722, "'": 238,
  '(': 333, ')': 333, '*': 389, '+': 584, ',': 278, '-': 333, '.': 278, '/': 278,
  '0': 556, '1': 556, '2': 556, '3': 556, '4': 556, '5': 556, '6': 556, '7': 556, '8': 556, '9': 556,
  ':': 333, ';': 333, '<': 584, '=': 584, '>': 584, '?': 611, '@': 975,
  A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 556, K: 722, L: 611, M: 833,
  N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  '[': 333, '\\': 278, ']': 333, '^': 584, _: 556, '`': 333,
  a: 556, b: 611, c: 556, d: 611, e: 556, f: 333, g: 611, h: 611, i: 278, j: 278, k: 556, l: 278, m: 889,
  n: 611, o: 611, p: 611, q: 611, r: 389, s: 556, t: 333, u: 611, v: 556, w: 778, x: 556, y: 556, z: 500,
  '{': 389, '|': 280, '}': 389, '~': 584,
  '•': 350, '–': 556, '—': 1000, '‘': 278, '’': 278, '“': 500, '”': 500, '…': 1000, '→': 987,
};

/** Exact glyph width in pt using standard PDF Type1 AFM metrics. */
function measurePdfText(text: string, size: number, bold = false, sans = false): number {
  const table = sans ? (bold ? HELVETICA_BOLD_W : HELVETICA_W) : (bold ? TIMES_BOLD_W : TIMES_ROMAN_W);
  const fallback = sans ? 556 : 500;
  let total = 0;
  for (const ch of text) {
    total += table[ch] ?? fallback;
  }
  return (total / 1000) * size;
}

function wrapText(text: string, maxWidth: number, size: number, bold = false, sans = false): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (measurePdfText(candidate, size, bold, sans) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function wrapRichText(text: string, maxWidth: number, size: number, sans = false): RichTextSegment[][] {
  // Group adjacent non-whitespace runs into unbreakable word units so "(Nagios" or "Docker,"
  // never split across lines at a bold/regular boundary.
  const units: RichTextSegment[][] = [];
  let currentUnit: RichTextSegment[] = [];
  const flushUnit = () => {
    if (currentUnit.length) {
      units.push(currentUnit);
      currentUnit = [];
    }
  };
  for (const seg of parseInlineBold(text)) {
    const tokens = seg.text.split(/(\s+)/);
    for (const token of tokens) {
      if (!token) continue;
      if (/^\s+$/.test(token)) {
        flushUnit();
      } else {
        const prev = currentUnit[currentUnit.length - 1];
        if (prev && prev.bold === seg.bold) prev.text += token;
        else currentUnit.push({ text: token, bold: seg.bold });
      }
    }
  }
  flushUnit();
  if (!units.length) return [];

  const unitWidth = (unit: RichTextSegment[]) => unit.reduce((sum, s) => sum + measurePdfText(s.text, size, s.bold, sans), 0);
  const spaceW = measurePdfText(' ', size, false, sans);

  const lines: RichTextSegment[][] = [];
  let line: RichTextSegment[] = [];
  let lineWidth = 0;

  const pushSeg = (seg: RichTextSegment) => {
    const prev = line[line.length - 1];
    if (prev && prev.bold === seg.bold) prev.text += seg.text;
    else line.push({ ...seg });
  };

  for (const unit of units) {
    const uw = unitWidth(unit);
    const needed = line.length ? spaceW + uw : uw;
    if (line.length && lineWidth + needed > maxWidth) {
      lines.push(line);
      line = [];
      lineWidth = 0;
    } else if (line.length) {
      pushSeg({ text: ' ', bold: false });
      lineWidth += spaceW;
    }
    for (const seg of unit) pushSeg(seg);
    lineWidth += uw;
  }
  if (line.length) lines.push(line);
  return lines;
}

export function emphasizeEducationMetrics(subtitle: string): string {
  if (subtitle.includes('**')) return subtitle;
  return subtitle.replace(/\b((?:CGPA|GPA|Percentage|Score)\s*:\s*[\d.]+%?)/gi, '**$1**');
}

function normalizeUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return trimmed;
  if (/^[\w.+-]+@[\w.-]+\.\w+$/.test(trimmed)) return 'mailto:' + trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(trimmed) || /^linkedin\.com|^github\.com/i.test(trimmed)) {
    return 'https://' + trimmed;
  }
  return undefined;
}

type PdfLinkAnnot = { x1: number; y1: number; x2: number; y2: number; url: string };
type PdfPage = { ops: string[]; annots: PdfLinkAnnot[] };

/**
 * Generates a real vector PDF 1.4 resume matching GeneralCV.pdf's exact A4 metrics:
 * A4 (595.28 x 841.89 pt), 43.2pt side margins, 28.2pt top margin,
 * #483A92 accent + #2E3092 links, 24.8pt name, 11.96pt section headings, 9.96pt body.
 */
export function buildResumePdfBytes(data: StructuredResume, rawStyle?: Partial<ResumeStyle>): Uint8Array {
  const style = normalizeResumeStyle(rawStyle);
  const compact = style.spacing === 'compact';
  const sans = style.fontFamily === 'sans';
  const [ar, ag, ab] = hexToRgb01(style.accentColor);
  const [lr, lg, lb] = hexToRgb01(style.linkColor ?? style.accentColor);
  const accentFill = `${pdfNum(ar)} ${pdfNum(ag)} ${pdfNum(ab)} rg`;
  const linkFill = `${pdfNum(lr)} ${pdfNum(lg)} ${pdfNum(lb)} rg`;
  const accentStroke = `${pdfNum(ar)} ${pdfNum(ag)} ${pdfNum(ab)} RG`;
  const bodyFill = '0 0 0 rg';

  const pageW = style.pageSize === 'letter' ? 612 : 595.28;
  const pageH = style.pageSize === 'letter' ? 792 : 841.89;
  const marginX = style.marginX ?? 43.2;

  const renderPages = (density: number): PdfPage[] => {
    const tight = compact || density < 1;
    const baseSize = numericFontSize(style.fontSize) * (compact ? 0.94 : 0.996) * density;
    const marginTop = (style.marginTop ?? 28.2) * (density < 1 ? 0.85 : 1);
    const marginBottom = tight ? 22 : 28;
    const contentW = pageW - marginX * 2;
    const lineH = baseSize * (tight ? 1.15 : 1.22);
    const skillStep = baseSize * (tight ? 1.21 : 1.29);

    const pages: PdfPage[] = [{ ops: [], annots: [] }];
    let pageIdx = 0;
    let y = pageH - marginTop;

    const ensureSpace = (needed: number) => {
      if (y - needed < marginBottom) {
        pages.push({ ops: [], annots: [] });
        pageIdx += 1;
        y = pageH - marginTop;
      }
    };

    const drawText = (
      text: string,
      x: number,
      yPos: number,
      size: number,
      fontKey: 'F1' | 'F2' | 'F3' | 'F4',
      fill: string,
    ) => {
      if (!text) return;
      if (fontKey !== 'F4' && text.includes('→')) {
        // Split out → so it renders as a crisp vector right arrow using PDF's built-in Symbol font (\256).
        const parts = text.split('→');
        let cx = x;
        parts.forEach((part, idx) => {
          if (part) {
            pages[pageIdx].ops.push(
              `BT /${fontKey} ${pdfNum(size)} Tf ${fill} 1 0 0 1 ${pdfNum(cx)} ${pdfNum(yPos)} Tm (${pdfEscape(part)}) Tj ET`,
            );
            cx += measurePdfText(part, size, fontKey === 'F2', sans);
          }
          if (idx < parts.length - 1) {
            pages[pageIdx].ops.push(
              `BT /F4 ${pdfNum(size)} Tf ${fill} 1 0 0 1 ${pdfNum(cx)} ${pdfNum(yPos)} Tm (\\256) Tj ET`,
            );
            cx += measurePdfText('→', size, false, sans);
          }
        });
        return;
      }
      pages[pageIdx].ops.push(
        `BT /${fontKey} ${pdfNum(size)} Tf ${fill} 1 0 0 1 ${pdfNum(x)} ${pdfNum(yPos)} Tm (${pdfEscape(text)}) Tj ET`,
      );
    };

    const addLink = (x: number, yPos: number, w: number, h: number, url?: string) => {
      const safe = normalizeUrl(url);
      if (!safe || w <= 0) return;
      pages[pageIdx].annots.push({ x1: x, y1: yPos - 2, x2: x + w, y2: yPos + h, url: safe });
    };

    const drawRule = (yPos: number, width = 0.65) => {
      pages[pageIdx].ops.push(
        `q ${accentStroke} ${pdfNum(width)} w ${pdfNum(marginX)} ${pdfNum(yPos)} m ${pdfNum(marginX + contentW)} ${pdfNum(yPos)} l S Q`,
      );
    };

    // Header matching GeneralCV.pdf (24.8pt name, 10pt regular two-column contacts)
    const nameSize = 24.8 * density;
    const nameW = measurePdfText(data.name, nameSize, false, sans);
    const nameX = style.headerAlign === 'center' ? (pageW - nameW) / 2 : marginX;
    y -= nameSize;
    drawText(data.name, nameX, y, nameSize, 'F1', accentFill);
    y -= tight ? 13 : 16;

    const contactSize = baseSize;
    if (data.contacts.length) {
      if (style.headerAlign === 'center') {
        const joined = data.contacts.map((c) => `${c.label}: ${c.value}`).join('  |  ');
        for (const line of wrapText(joined, contentW, contactSize, false, sans)) {
          const lw = measurePdfText(line, contactSize, false, sans);
          drawText(line, (pageW - lw) / 2, y, contactSize, 'F1', bodyFill);
          y -= contactSize * 1.22;
        }
      } else {
        const left = data.contacts.filter((_, idx) => idx % 2 === 0);
        const right = data.contacts.filter((_, idx) => idx % 2 === 1);
        const rows = Math.max(left.length, right.length);
        for (let i = 0; i < rows; i += 1) {
          if (left[i]) {
            const prefix = `${left[i].label}: `;
            const pw = measurePdfText(prefix, contactSize, false, sans) + 1.5;
            const vw = measurePdfText(left[i].value, contactSize, false, sans);
            drawText(prefix, marginX, y, contactSize, 'F1', bodyFill);
            drawText(left[i].value, marginX + pw, y, contactSize, 'F1', linkFill);
            addLink(marginX + pw, y, vw, contactSize, left[i].url ?? left[i].value);
          }
          if (right[i]) {
            const prefix = `${right[i].label}: `;
            const pw = measurePdfText(prefix, contactSize, false, sans) + 1.5;
            const vw = measurePdfText(right[i].value, contactSize, false, sans);
            const startX = marginX + contentW - (pw + vw);
            drawText(prefix, startX, y, contactSize, 'F1', bodyFill);
            drawText(right[i].value, startX + pw, y, contactSize, 'F1', linkFill);
            addLink(startX + pw, y, vw, contactSize, right[i].url ?? right[i].value);
          }
          y -= tight ? 11 : 12;
        }
      }
    }

    const drawSectionHeading = (heading: string, first = false) => {
      y -= first ? (tight ? 10 : 13) : (tight ? 6.5 : 9.5);
      ensureSpace(26);
      drawText(heading.toUpperCase(), marginX, y, baseSize * 1.2, 'F1', accentFill);
      y -= 3.2;
      drawRule(y, 0.65);
      y -= tight ? 10.5 : 11.8;
    };

    const drawRichLine = (segments: RichTextSegment[], startX: number, yPos: number, size: number, fill: string) => {
      let cx = startX;
      for (const seg of segments) {
        if (!seg.text) continue;
        drawText(seg.text, cx, yPos, size, seg.bold ? 'F2' : 'F1', fill);
        cx += measurePdfText(seg.text, size, seg.bold, sans);
      }
    };

    let isFirstSection = true;
    if (data.summary?.trim()) {
      drawSectionHeading('Summary', isFirstSection);
      isFirstSection = false;
      for (const richLine of wrapRichText(data.summary.trim(), contentW, baseSize, sans)) {
        ensureSpace(lineH);
        drawRichLine(richLine, marginX, y, baseSize, bodyFill);
        y -= lineH;
      }
    }

    for (const section of data.sections) {
      drawSectionHeading(section.heading, isFirstSection);
      isFirstSection = false;

      if (section.kind === 'skills') {
        const labelColW = contentW * 0.277;
        const valX = marginX + labelColW;
        const valW = contentW - labelColW;
        for (const row of section.skills) {
          const wrapped = wrapText(row.items, valW, baseSize, false, sans);
          ensureSpace(Math.max(1, wrapped.length) * skillStep);
          drawText('•', marginX, y, baseSize, 'F1', bodyFill);
          drawText(`${row.category}:`, marginX + 10, y, baseSize, 'F2', accentFill);
          wrapped.forEach((line, idx) => {
            drawText(line, valX, y - idx * lineH, baseSize, 'F1', bodyFill);
          });
          y -= wrapped.length === 1 ? skillStep : wrapped.length * lineH + 1.5;
        }
        continue;
      }

      const isEducationSection = /education|academic/i.test(section.heading);
      const normalizedEntries = section.entries.map((raw) => normalizeEntryLayout(raw, section.heading));

      for (let i = 0; i < normalizedEntries.length; i += 1) {
        const entry = normalizedEntries[i];
        const isEducationEntry = isEducationSection || Boolean(entry.location && entry.subtitle);
        ensureSpace(lineH * 1.6);

        let cursorX = marginX;
        drawText(entry.title, cursorX, y, baseSize, 'F2', accentFill);
        cursorX += measurePdfText(entry.title, baseSize, true, sans);

        if (entry.links?.length) {
          for (const link of entry.links) {
            const sep = ' | ';
            drawText(sep, cursorX, y, baseSize, 'F1', bodyFill);
            cursorX += measurePdfText(sep, baseSize, false, sans);
            drawText(link.label, cursorX, y, baseSize, 'F1', linkFill);
            const lw = measurePdfText(link.label, baseSize, false, sans);
            addLink(cursorX, y, lw, baseSize, link.url);
            cursorX += lw;
          }
        }

        const rightTop = isEducationEntry ? (entry.location ?? '') : (entry.date ?? '');
        if (rightTop) {
          const rw = measurePdfText(rightTop, baseSize, false, sans);
          drawText(rightTop, marginX + contentW - rw, y, baseSize, 'F1', bodyFill);
        }
        y -= lineH;

        if (entry.subtitle) {
          ensureSpace(lineH);
          if (isEducationEntry) {
            drawRichLine(parseInlineBold(emphasizeEducationMetrics(entry.subtitle)), marginX, y, baseSize, bodyFill);
          } else {
            drawText(entry.subtitle, marginX, y, baseSize, 'F3', bodyFill);
          }
          if (isEducationEntry && entry.date) {
            const dw = measurePdfText(entry.date, baseSize, false, sans);
            drawText(entry.date, marginX + contentW - dw, y, baseSize, 'F1', bodyFill);
          }
          y -= lineH;
        }

        const bulletX = marginX + 10;
        const textX = marginX + 20;
        const textW = contentW - 20;
        for (const bullet of entry.bullets) {
          const lines = wrapRichText(bullet, textW, baseSize, sans);
          ensureSpace(lines.length * lineH);
          drawText('•', bulletX, y, baseSize, 'F1', bodyFill);
          lines.forEach((richLine, idx) => {
            drawRichLine(richLine, textX, y - idx * lineH, baseSize, bodyFill);
          });
          y -= lines.length * lineH + (tight ? 0.5 : 1.1);
        }

        if (entry.techStack?.trim()) {
          const full = `**Tech Stack:** ${entry.techStack.trim()}`;
          const lines = wrapRichText(full, textW, baseSize, sans);
          ensureSpace(lines.length * lineH);
          drawText('•', bulletX, y, baseSize, 'F1', bodyFill);
          lines.forEach((richLine, idx) => {
            drawRichLine(richLine, textX, y - idx * lineH, baseSize, bodyFill);
          });
          y -= lines.length * lineH + (tight ? 0.5 : 1.1);
        }

        if (i < normalizedEntries.length - 1) {
          const hasBody = entry.bullets.length > 0 || Boolean(entry.techStack?.trim());
          y -= hasBody ? (tight ? 3.2 : 5.2) : isEducationEntry ? (tight ? 2.4 : 3.6) : (tight ? 1 : 1.8);
        }
      }
    }
    return pages;
  };

  // Auto-fit slightly overflowing 1-page CVs cleanly onto 1 single page (like LaTeX / Overleaf).
  let pages = renderPages(1);
  if (pages.length === 2) {
    const fitted94 = renderPages(0.94);
    if (fitted94.length === 1) {
      pages = fitted94;
    } else {
      const fitted89 = renderPages(0.89);
      if (fitted89.length === 1) pages = fitted89;
    }
  }

  const encoder = new TextEncoder();
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj('');
  const pagesId = addObj('');
  const f1 = addObj(`<< /Type /Font /Subtype /Type1 /BaseFont /${sans ? 'Helvetica' : 'Times-Roman'} /Encoding /WinAnsiEncoding >>`);
  const f2 = addObj(`<< /Type /Font /Subtype /Type1 /BaseFont /${sans ? 'Helvetica-Bold' : 'Times-Bold'} /Encoding /WinAnsiEncoding >>`);
  const f3 = addObj(`<< /Type /Font /Subtype /Type1 /BaseFont /${sans ? 'Helvetica-Oblique' : 'Times-Italic'} /Encoding /WinAnsiEncoding >>`);
  const f4 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>');

  const pageIds: number[] = [];
  for (const page of pages) {
    const stream = page.ops.join('\n');
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const annotIds: number[] = [];
    for (const annot of page.annots) {
      const escapedUrl = annot.url.replace(/[()\\]/g, (c) => '\\' + c);
      annotIds.push(addObj(
        `<< /Type /Annot /Subtype /Link /Rect [${pdfNum(annot.x1)} ${pdfNum(annot.y1)} ${pdfNum(annot.x2)} ${pdfNum(annot.y2)}] /Border [0 0 0] /A << /S /URI /URI (${escapedUrl}) >> >>`,
      ));
    }
    const annotRef = annotIds.length ? ` /Annots [${annotIds.map((id) => `${id} 0 R`).join(' ')}]` : '';
    const pId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pdfNum(pageW)} ${pdfNum(pageH)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R /F4 ${f4} 0 R >> >> /Contents ${contentId} 0 R${annotRef} >>`,
    );
    pageIds.push(pId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  const chunks: Uint8Array[] = [];
  let offset = 0;
  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushText = (txt: string) => pushBytes(encoder.encode(txt));

  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(offset);
    pushText(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`);
  }

  const xrefOffset = offset;
  pushText(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= objects.length; i += 1) {
    pushText(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

// Zero-dependency genuine OOXML (.docx) generator using STORE ZIP + CRC-32

function xmlEscape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries: { name: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const centralDir: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    parts.push(local, data);
    centralDir.push(central);
    offset += local.length + data.length;
  }

  const centralSize = centralDir.reduce((sum, c) => sum + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const all = [...parts, ...centralDir, eocd];
  const total = all.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of all) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

export function buildResumeDocxBytes(data: StructuredResume, rawStyle?: Partial<ResumeStyle>): Uint8Array {
  const style = normalizeResumeStyle(rawStyle);
  const accent = style.accentColor.slice(1);
  const linkHex = (style.linkColor ?? style.accentColor).slice(1);
  const font = style.fontFamily === 'sans' ? 'Calibri' : 'Georgia';
  const compact = style.spacing === 'compact';
  const isA4 = style.pageSize !== 'letter';
  const pgW = isA4 ? 11906 : 12240;
  const pgH = isA4 ? 16838 : 15840;
  const baseHalfPt = Math.round(numericFontSize(style.fontSize) * (compact ? 1.9 : 2));
  const marginX = Math.round((style.marginX ?? 43.2) * 20);
  const marginY = Math.round((style.marginTop ?? 28.2) * 20);
  const contentW = pgW - marginX * 2;
  const bodyColor = '000000';

  const rels: { id: string; url: string }[] = [];
  const registerLink = (raw?: string): string | null => {
    const safe = normalizeUrl(raw);
    if (!safe) return null;
    const id = `rIdLink${rels.length + 1}`;
    rels.push({ id, url: safe });
    return id;
  };

  const runXml = (
    text: string,
    opts?: { size?: number; bold?: boolean; italic?: boolean; color?: string },
  ) => {
    const sz = opts?.size ?? baseHalfPt;
    return `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>${opts?.bold ? '<w:b/>' : ''}${opts?.italic ? '<w:i/>' : ''}<w:color w:val="${opts?.color ?? bodyColor}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r>`;
  };

  const richRunsXml = (text: string, opts?: { size?: number; italic?: boolean; color?: string }) => (
    parseInlineBold(text)
      .filter((seg) => seg.text.length > 0)
      .map((seg) => runXml(seg.text, { ...opts, bold: seg.bold }))
      .join('')
  );

  const linkRunXml = (label: string, url?: string, size = baseHalfPt) => {
    const relId = registerLink(url);
    const inner = runXml(label, { size, color: linkHex });
    return relId ? `<w:hyperlink r:id="${relId}">${inner}</w:hyperlink>` : inner;
  };

  const paraXml = (inner: string, opts?: { align?: 'left' | 'center' | 'right'; before?: number; after?: number; borderBottom?: boolean; tabRight?: boolean; indentLeft?: number; hanging?: number }) => {
    const jc = opts?.align ? `<w:jc w:val="${opts.align}"/>` : '';
    const sp = `<w:spacing w:before="${opts?.before ?? 0}" w:after="${opts?.after ?? (compact ? 25 : 40)}" w:line="${compact ? 245 : 270}" w:lineRule="auto"/>`;
    const bdr = opts?.borderBottom
      ? `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="${accent}"/></w:pBdr>`
      : '';
    const tabs = opts?.tabRight ? `<w:tabs><w:tab w:val="right" w:pos="${contentW}"/></w:tabs>` : '';
    const ind = opts?.indentLeft
      ? `<w:ind w:left="${opts.indentLeft}"${opts.hanging ? ` w:hanging="${opts.hanging}"` : ''}/>`
      : '';
    return `<w:p><w:pPr>${jc}${sp}${bdr}${tabs}${ind}</w:pPr>${inner}</w:p>`;
  };

  const noBorders = '<w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/></w:tblBorders>';
  const noMargins = '<w:tblCellMar><w:top w:w="10" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="10" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar>';

  const bodyParts: string[] = [];

  bodyParts.push(paraXml(runXml(data.name, { size: 50, color: accent }), {
    align: style.headerAlign,
    after: 80,
  }));

  if (data.contacts.length) {
    if (style.headerAlign === 'center') {
      const runs = data.contacts.flatMap((c, idx) => [
        ...(idx > 0 ? [runXml('  |  ')] : []),
        runXml(`${c.label}: `),
        linkRunXml(c.value, c.url ?? c.value),
      ]).join('');
      bodyParts.push(paraXml(runs, { align: 'center', after: 80 }));
    } else {
      const left = data.contacts.filter((_, idx) => idx % 2 === 0);
      const right = data.contacts.filter((_, idx) => idx % 2 === 1);
      const rows = Math.max(left.length, right.length);
      const colW = Math.floor(contentW / 2);
      const rowXmls: string[] = [];
      for (let i = 0; i < rows; i += 1) {
        const lXml = left[i]
          ? runXml(`${left[i].label}: `) + linkRunXml(left[i].value, left[i].url ?? left[i].value)
          : '';
        const rXml = right[i]
          ? runXml(`${right[i].label}: `) + linkRunXml(right[i].value, right[i].url ?? right[i].value)
          : '';
        rowXmls.push(`<w:tr><w:tc><w:tcPr><w:tcW w:w="${colW}" w:type="dxa"/></w:tcPr>${paraXml(lXml, { after: 18 })}</w:tc><w:tc><w:tcPr><w:tcW w:w="${contentW - colW}" w:type="dxa"/></w:tcPr>${paraXml(rXml, { align: 'right', after: 18 })}</w:tc></w:tr>`);
      }
      bodyParts.push(`<w:tbl><w:tblPr><w:tblW w:w="${contentW}" w:type="dxa"/>${noBorders}${noMargins}</w:tblPr><w:tblGrid><w:gridCol w:w="${colW}"/><w:gridCol w:w="${contentW - colW}"/></w:tblGrid>${rowXmls.join('')}</w:tbl>`);
    }
  }

  const addSectionHeading = (heading: string) => {
    bodyParts.push(paraXml(runXml(heading.toUpperCase(), { size: baseHalfPt + 4, bold: true, color: accent }), {
      before: compact ? 140 : 200,
      after: compact ? 50 : 75,
      borderBottom: true,
    }));
  };

  if (data.summary?.trim()) {
    addSectionHeading('Summary');
    bodyParts.push(paraXml(richRunsXml(data.summary.trim())));
  }

  for (const section of data.sections) {
    addSectionHeading(section.heading);
    if (section.kind === 'skills') {
      const col1 = Math.round(contentW * 0.277);
      const col2 = contentW - col1;
      const rows = section.skills.map((row) =>
        `<w:tr><w:tc><w:tcPr><w:tcW w:w="${col1}" w:type="dxa"/></w:tcPr>${paraXml(runXml('• ') + runXml(`${row.category}:`, { bold: true, color: accent }), { after: compact ? 18 : 28 })}</w:tc><w:tc><w:tcPr><w:tcW w:w="${col2}" w:type="dxa"/></w:tcPr>${paraXml(runXml(row.items), { after: compact ? 18 : 28 })}</w:tc></w:tr>`,
      ).join('');
      bodyParts.push(`<w:tbl><w:tblPr><w:tblW w:w="${contentW}" w:type="dxa"/>${noBorders}${noMargins}</w:tblPr><w:tblGrid><w:gridCol w:w="${col1}"/><w:gridCol w:w="${col2}"/></w:tblGrid>${rows}</w:tbl>`);
      continue;
    }

    const normalizedEntries = section.entries.map((raw) => normalizeEntryLayout(raw, section.heading));
    for (const entry of normalizedEntries) {
      const linkXml = (entry.links ?? []).map((l) => runXml(' | ') + linkRunXml(l.label, l.url)).join('');
      const rightTop = entry.location && entry.subtitle ? entry.location : (entry.date ?? '');
      const titleLine = runXml(entry.title, { bold: true, color: accent })
        + linkXml
        + (rightTop ? `<w:r><w:tab/></w:r>${runXml(rightTop)}` : '');
      bodyParts.push(paraXml(titleLine, { tabRight: true, before: compact ? 45 : 75, after: 10 }));

      if (entry.subtitle) {
        const subInner = entry.location
          ? richRunsXml(emphasizeEducationMetrics(entry.subtitle))
          : runXml(entry.subtitle, { italic: true });
        const subLine = subInner
          + (entry.location && entry.date ? `<w:r><w:tab/></w:r>${runXml(entry.date)}` : '');
        bodyParts.push(paraXml(subLine, { tabRight: Boolean(entry.location && entry.date), after: 15 }));
      }

      for (const bullet of entry.bullets) {
        bodyParts.push(paraXml(runXml('• ') + richRunsXml(bullet), { indentLeft: 260, hanging: 140, after: compact ? 18 : 30 }));
      }

      if (entry.techStack?.trim()) {
        bodyParts.push(paraXml(
          runXml('• Tech Stack: ', { bold: true }) + richRunsXml(entry.techStack.trim()),
          { indentLeft: 260, hanging: 140, after: compact ? 25 : 45 },
        ));
      }
    }
  }

  const encoder = new TextEncoder();
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${rels.map((r) => `  <Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEscape(r.url)}" TargetMode="External"/>`).join('\n')}
</Relationships>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="${pgW}" w:h="${pgH}"/>
      <w:pgMar w:top="${marginY}" w:right="${marginX}" w:bottom="${marginY + 120}" w:left="${marginX}" w:header="360" w:footer="360" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  return buildZip([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
    { name: '_rels/.rels', data: encoder.encode(rootRels) },
    { name: 'word/_rels/document.xml.rels', data: encoder.encode(docRels) },
    { name: 'word/document.xml', data: encoder.encode(documentXml) },
  ]);
}

function triggerDownload(bytes: Uint8Array, mime: string, filename: string) {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function downloadResumePdf(data: StructuredResume, style: ResumeStyle, filename = 'tailored-resume.pdf') {
  triggerDownload(buildResumePdfBytes(data, style), 'application/pdf', filename);
}

export function downloadResumeDocx(data: StructuredResume, style: ResumeStyle, filename = 'tailored-resume.docx') {
  triggerDownload(
    buildResumeDocxBytes(data, style),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    filename,
  );
}
