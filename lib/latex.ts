export type LatexFontSize = '10pt' | '11pt' | '12pt';

export type LatexParts = {
  preamble: string;
  beginTag: string;
  body: string;
  endTag: string;
  trailer: string;
  hasDocumentEnv: boolean;
};

export type DiffLine = {
  type: 'same' | 'removed' | 'added';
  text: string;
};

const BEGIN_DOC = '\\begin{document}';
const END_DOC = '\\end{document}';

/**
 * Splits a LaTeX document so the preamble (documentclass, font sizes, margins,
 * packages, custom macros) can stay byte-for-byte untouched during keyword tailoring.
 */
export function splitLatexDocument(source: string): LatexParts {
  const beginIdx = source.indexOf(BEGIN_DOC);
  const endIdx = source.lastIndexOf(END_DOC);

  if (beginIdx === -1 || endIdx === -1 || endIdx <= beginIdx) {
    return {
      preamble: '',
      beginTag: '',
      body: source,
      endTag: '',
      trailer: '',
      hasDocumentEnv: false,
    };
  }

  return {
    preamble: source.slice(0, beginIdx),
    beginTag: BEGIN_DOC,
    body: source.slice(beginIdx + BEGIN_DOC.length, endIdx),
    endTag: END_DOC,
    trailer: source.slice(endIdx + END_DOC.length),
    hasDocumentEnv: true,
  };
}

export function reassembleLatexDocument(parts: LatexParts, updatedBody: string): string {
  if (!parts.hasDocumentEnv) return updatedBody;
  return `${parts.preamble}${parts.beginTag}${updatedBody}${parts.endTag}${parts.trailer}`;
}

function stripLatexComments(source: string): string {
  return source
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      for (let i = 0; i < line.length; i += 1) {
        if (line[i] === '%') {
          let backslashes = 0;
          for (let j = i - 1; j >= 0 && line[j] === '\\'; j -= 1) backslashes += 1;
          if (backslashes % 2 === 0) return line.slice(0, i);
        }
      }
      return line;
    })
    .join('\n');
}

function countBraces(source: string): { open: number; close: number; balanced: boolean } {
  let open = 0;
  let close = 0;
  let depth = 0;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '{') {
      open += 1;
      depth += 1;
    } else if (ch === '}') {
      close += 1;
      depth -= 1;
      if (depth < 0) return { open, close, balanced: false };
    }
  }
  return { open, close, balanced: depth === 0 };
}

function environmentCounts(source: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const match of source.matchAll(/\\begin\{([^}]+)\}/g)) {
    const name = match[1].trim();
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  for (const match of source.matchAll(/\\end\{([^}]+)\}/g)) {
    const name = match[1].trim();
    counts.set(name, (counts.get(name) ?? 0) - 1);
  }
  return counts;
}

export function validateTailoredLatex(
  originalBody: string,
  updatedBody: string,
  mode: 'preserve' | 'template',
): { ok: boolean; error?: string; warnings: string[] } {
  const warnings: string[] = [];
  if (!updatedBody.trim()) {
    return { ok: false, error: 'Gemini returned empty LaTeX content.', warnings };
  }

  const uncommented = stripLatexComments(updatedBody);
  if (mode === 'preserve') {
    if (/\\documentclass\b|\\begin\{document\}|\\end\{document\}/.test(uncommented)) {
      return {
        ok: false,
        error: 'Gemini modified document boundaries instead of only the body. Please try again.',
        warnings,
      };
    }
  } else if (!uncommented.includes(BEGIN_DOC) || !uncommented.includes(END_DOC)) {
    return {
      ok: false,
      error: 'Generated LaTeX is missing \\begin{document} or \\end{document}. Please try again.',
      warnings,
    };
  }

  const braces = countBraces(uncommented);
  if (!braces.balanced) {
    return {
      ok: false,
      error: 'Generated LaTeX has unbalanced braces. Your original resume was left untouched.',
      warnings,
    };
  }

  const envDiff = environmentCounts(uncommented);
  for (const [env, balance] of envDiff.entries()) {
    if (balance !== 0) {
      return {
        ok: false,
        error: `Generated LaTeX has mismatched \\begin{${env}} / \\end{${env}} tags. Please try again.`,
        warnings,
      };
    }
  }

  if (mode === 'preserve' && originalBody.trim().length > 0) {
    const origLen = stripLatexComments(originalBody).replace(/\s+/g, ' ').trim().length;
    const nextLen = uncommented.replace(/\s+/g, ' ').trim().length;
    if (origLen > 0) {
      const growth = (nextLen - origLen) / origLen;
      if (growth > 0.16) {
        warnings.push(
          `Content grew by ~${Math.round(growth * 100)}%. Check page count in Overleaf to make sure it still fits on the same page(s).`,
        );
      }
    }
  }

  return { ok: true, warnings };
}

/**
 * Converts LaTeX resume source to readable plain text for offline keyword matching.
 */
export function latexToPlainText(source: string): string {
  const { body } = splitLatexDocument(source);
  return stripLatexComments(body)
    .replace(/\\href\{[^}]*\}\{([^}]*)\}/g, '$1')
    .replace(/\\url\{([^}]*)\}/g, '$1')
    .replace(/\\item\b/g, '\n- ')
    .replace(/\\\\(?:\[[^\]]*\])?/g, '\n')
    .replace(/\\&/g, '&')
    .replace(/\\%/g, '%')
    .replace(/\\\$/g, '$')
    .replace(/\\#/g, '#')
    .replace(/\\_/g, '_')
    .replace(/\\(?:text|emph|textbf|textit|underline|small|large|Large|LARGE|huge|Huge|scshape|bfseries|itshape|color|vspace|hspace|section|subsection|subsubsection)\*?(?:\[[^\]]*\])?/g, ' ')
    .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?/g, ' ')
    .replace(/[{}]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Computes a simple line-level diff using LCS (bounded for speed on large files).
 */
export function buildLineDiff(original: string, updated: string, maxLines = 400): DiffLine[] {
  const a = original.replace(/\r\n?/g, '\n').split('\n');
  const b = updated.replace(/\r\n?/g, '\n').split('\n');

  if (a.length > maxLines || b.length > maxLines) {
    return b.map((text, idx) => ({
      type: a[idx] === text ? 'same' : 'added',
      text,
    }));
  }

  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const diff: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      diff.push({ type: 'same', text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      diff.push({ type: 'removed', text: a[i] });
      i += 1;
    } else {
      diff.push({ type: 'added', text: b[j] });
      j += 1;
    }
  }
  while (i < m) {
    diff.push({ type: 'removed', text: a[i] });
    i += 1;
  }
  while (j < n) {
    diff.push({ type: 'added', text: b[j] });
    j += 1;
  }
  return diff;
}

export function isLatexFontSize(value: unknown): value is LatexFontSize {
  return value === '10pt' || value === '11pt' || value === '12pt';
}
