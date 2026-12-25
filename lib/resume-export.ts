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

/** Approximate glyph width in pt for built-in Times / Helvetica fonts. */
function measurePdfText(text: string, size: number, bold = false, sans = false): number {
  let factor = 0;
  for (const ch of text.replace(/→/g, '->')) {
    if ('ilIj.,:;|!`\'"'.includes(ch)) factor += sans ? 0.27 : 0.25;
    else if (ch === ' ') factor += sans ? 0.30 : 0.28;
    else if ('mwMW'.includes(ch)) factor += sans ? 0.87 : 0.84;
    else if (ch >= 'A' && ch <= 'Z') factor += sans ? 0.68 : 0.67;
    else if (ch >= '0' && ch <= '9') factor += 0.52;
    else if (ch === '•') factor += 0.38;
    else factor += sans ? 0.53 : 0.47;
  }
  return factor * size * (bold ? 1.09 : 1);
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
  const words: { text: string; bold: boolean }[] = [];
  for (const seg of parseInlineBold(text)) {
    const tokens = seg.text.split(/(\s+)/);
    for (const token of tokens) {
      if (!token) continue;
      if (/^\s+$/.test(token)) {
        if (words.length && words[words.length - 1].text !== ' ') {
          words.push({ text: ' ', bold: false });
        }
      } else {
        words.push({ text: token, bold: seg.bold });
      }
    }
  }
  while (words.length && words[words.length - 1].text === ' ') words.pop();
  if (!words.length) return [];

  const lines: RichTextSegment[][] = [];
  let line: RichTextSegment[] = [];
  let lineWidth = 0;

  const pushToken = (token: RichTextSegment) => {
    const prev = line[line.length - 1];
    if (prev && prev.bold === token.bold) prev.text += token.text;
    else line.push({ ...token });
  };

  for (const token of words) {
    if (token.text === ' ') {
      if (!line.length) continue;
      const w = measurePdfText(' ', size, false, sans);
      if (lineWidth + w <= maxWidth) {
        pushToken(token);
        lineWidth += w;
      }
      continue;
    }
    const w = measurePdfText(token.text, size, token.bold, sans);
    if (line.length && lineWidth + w > maxWidth) {
      while (line.length && !line[line.length - 1].text.trim()) line.pop();
      if (line.length) {
        const last = line[line.length - 1];
        last.text = last.text.replace(/\s+$/, '');
        lines.push(line);
      }
      line = [{ ...token }];
      lineWidth = w;
    } else {
      pushToken(token);
      lineWidth += w;
    }
  }
  if (line.length) {
    const last = line[line.length - 1];
    last.text = last.text.replace(/\s+$/, '');
    if (last.text || line.length > 1) lines.push(line);
  }
  return lines;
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
  const baseSize = numericFontSize(style.fontSize) * (compact ? 0.94 : 0.996);
  const [ar, ag, ab] = hexToRgb01(style.accentColor);
  const [lr, lg, lb] = hexToRgb01(style.linkColor ?? style.accentColor);
  const accentFill = `${pdfNum(ar)} ${pdfNum(ag)} ${pdfNum(ab)} rg`;
  const linkFill = `${pdfNum(lr)} ${pdfNum(lg)} ${pdfNum(lb)} rg`;
  const accentStroke = `${pdfNum(ar)} ${pdfNum(ag)} ${pdfNum(ab)} RG`;
  const bodyFill = '0 0 0 rg';

  const pageW = style.pageSize === 'letter' ? 612 : 595.28;
  const pageH = style.pageSize === 'letter' ? 792 : 841.89;
  const marginX = style.marginX ?? 43.2;
  const marginTop = style.marginTop ?? 28.2;
  const marginBottom = compact ? 28 : 38;
  const contentW = pageW - marginX * 2;
  const lineH = baseSize * (compact ? 1.22 : 1.32);
  const skillStep = compact ? baseSize * 1.28 : baseSize * 1.40;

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
    fontKey: 'F1' | 'F2' | 'F3',
    fill: string,
  ) => {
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
  const nameSize = 24.8;
  const nameW = measurePdfText(data.name, nameSize, false, sans);
  const nameX = style.headerAlign === 'center' ? (pageW - nameW) / 2 : marginX;
  y -= nameSize;
  drawText(data.name, nameX, y, nameSize, 'F1', accentFill);
  y -= compact ? 15 : 18;

  const contactSize = baseSize;
  if (data.contacts.length) {
    if (style.headerAlign === 'center') {
      const joined = data.contacts.map((c) => `${c.label}: ${c.value}`).join('  |  ');
      for (const line of wrapText(joined, contentW, contactSize, false, sans)) {
        const lw = measurePdfText(line, contactSize, false, sans);
        drawText(line, (pageW - lw) / 2, y, contactSize, 'F1', bodyFill);
        y -= contactSize * 1.25;
      }
    } else {
      const left = data.contacts.filter((_, idx) => idx % 2 === 0);
      const right = data.contacts.filter((_, idx) => idx % 2 === 1);
      const rows = Math.max(left.length, right.length);
      for (let i = 0; i < rows; i += 1) {
        if (left[i]) {
          const prefix = `${left[i].label}: `;
          const pw = measurePdfText(prefix, contactSize, false, sans) + 2;
          const vw = measurePdfText(left[i].value, contactSize, false, sans);
          drawText(prefix, marginX, y, contactSize, 'F1', bodyFill);
          drawText(left[i].value, marginX + pw, y, contactSize, 'F1', linkFill);
          addLink(marginX + pw, y, vw, contactSize, left[i].url ?? left[i].value);
        }
        if (right[i]) {
          const prefix = `${right[i].label}: `;
          const pw = measurePdfText(prefix, contactSize, false, sans) + 2;
          const vw = measurePdfText(right[i].value, contactSize, false, sans);
          const startX = marginX + contentW - (pw + vw);
          drawText(prefix, startX, y, contactSize, 'F1', bodyFill);
          drawText(right[i].value, startX + pw, y, contactSize, 'F1', linkFill);
          addLink(startX + pw, y, vw, contactSize, right[i].url ?? right[i].value);
        }
        y -= compact ? 11.5 : 12.6;
      }
    }
  }

  const drawSectionHeading = (heading: string, first = false) => {
    y -= first ? (compact ? 12 : 16) : (compact ? 8 : 11.5);
    ensureSpace(28);
    drawText(heading.toUpperCase(), marginX, y, baseSize * 1.2, 'F1', accentFill);
    y -= 3.5;
    drawRule(y, 0.65);
    y -= compact ? 11.5 : 13;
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
        y -= wrapped.length === 1 ? skillStep : wrapped.length * lineH + 2;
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
      drawText(entry.title, cursorX, y, baseSize, isEducationEntry ? 'F2' : 'F2', accentFill);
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
        drawText(entry.subtitle, marginX, y, baseSize, isEducationEntry ? 'F1' : 'F3', bodyFill);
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
        y -= lines.length * lineH + (compact ? 0.5 : 1.5);
      }

      if (entry.techStack?.trim()) {
        const full = `**Tech Stack:** ${entry.techStack.trim()}`;
        const lines = wrapRichText(full, textW, baseSize, sans);
        ensureSpace(lines.length * lineH);
        drawText('•', bulletX, y, baseSize, 'F1', bodyFill);
        lines.forEach((richLine, idx) => {
          drawRichLine(richLine, textX, y - idx * lineH, baseSize, bodyFill);
        });
        y -= lines.length * lineH + (compact ? 0.5 : 1.5);
      }

      if (i < normalizedEntries.length - 1) {
        const hasBody = entry.bullets.length > 0 || Boolean(entry.techStack?.trim());
        y -= hasBody ? (compact ? 4 : 7) : isEducationEntry ? (compact ? 3 : 4.5) : (compact ? 1 : 2.2);
      }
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
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pdfNum(pageW)} ${pdfNum(pageH)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >> >> /Contents ${contentId} 0 R${annotRef} >>`,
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
        const subLine = runXml(entry.subtitle, { italic: !entry.location })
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
