'use client';

import type { ReactNode } from 'react';
import { normalizeCitationNumbers } from '@/lib/study';

const INLINE_PATTERN = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*|\[\s*\d+(?:\s*[-–,]\s*\d+)*\s*\])/g;

function renderInline(text: string, turnId: string, maxCitations: number, keyPrefix: string): ReactNode[] {
  const parts = text.split(INLINE_PATTERN);
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (!part) return null;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return <code key={key} className="inline-code">{part.slice(1, -1)}</code>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={key}>{part.slice(1, -1)}</em>;
    }
    const citationMatch = /^\[\s*(\d+(?:\s*[-–,]\s*\d+)*)\s*\]$/.exec(part);
    if (citationMatch && maxCitations > 0) {
      const nums = normalizeCitationNumbers(citationMatch[1]);
      if (nums.length && nums.every((num) => num >= 1 && num <= maxCitations)) {
        return (
          <span key={key} className="citation-group">
            {nums.map((num, idx) => (
              <a
                key={`${key}-c-${idx}`}
                className="inline-citation"
                href={`#${turnId}-${num}`}
                onClick={() => {
                  const target = document.getElementById(`${turnId}-${num}`);
                  if (target instanceof HTMLDetailsElement) target.open = true;
                }}
              >
                {num}
              </a>
            ))}
          </span>
        );
      }
    }
    return part;
  });
}

/**
 * Safe, zero-dependency Markdown renderer (pure JSX, no dangerouslySetInnerHTML).
 * Supports headings, bold, italic, inline code, fenced code blocks, lists, and citation links.
 */
export function MarkdownAnswer({
  text,
  turnId,
  maxCitations,
}: {
  text: string;
  turnId: string;
  maxCitations: number;
}) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }

    if (line.trimStart().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].trimStart().startsWith('```')) {
        codeLines.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push(
        <pre key={`code-${index}`} className="code-block" data-lang={lang || undefined}>
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(line.trim());
    if (heading) {
      blocks.push(
        <h4 key={`h-${index}`} className="md-heading">
          {renderInline(heading[2], turnId, maxCitations, `h-${index}`)}
        </h4>,
      );
      index += 1;
      continue;
    }

    if (/^[-*]\s+/.test(line.trim())) {
      const items: string[] = [];
      const startIndex = index;
      while (index < lines.length && /^[-*]\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^[-*]\s+/, ''));
        index += 1;
      }
      blocks.push(
        <ul key={`ul-${startIndex}`} className="md-list">
          {items.map((item, i) => (
            <li key={`li-${startIndex}-${i}`}>
              {renderInline(item, turnId, maxCitations, `ul-${startIndex}-${i}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(line.trim())) {
      const items: string[] = [];
      const startIndex = index;
      while (index < lines.length && /^\d+\.\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^\d+\.\s+/, ''));
        index += 1;
      }
      blocks.push(
        <ol key={`ol-${startIndex}`} className="md-list">
          {items.map((item, i) => (
            <li key={`li-${startIndex}-${i}`}>
              {renderInline(item, turnId, maxCitations, `ol-${startIndex}-${i}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    const paragraphLines: string[] = [];
    const startIndex = index;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !lines[index].trimStart().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[index].trim()) &&
      !/^[-*]\s+/.test(lines[index].trim()) &&
      !/^\d+\.\s+/.test(lines[index].trim())
    ) {
      paragraphLines.push(lines[index]);
      index += 1;
    }
    blocks.push(
      <p key={`p-${startIndex}`}>
        {renderInline(paragraphLines.join('\n'), turnId, maxCitations, `p-${startIndex}`)}
      </p>,
    );
  }

  return <div className="markdown-answer">{blocks}</div>;
}
