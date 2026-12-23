export const MAX_PDF_BYTES = 4 * 1024 * 1024;

export type StudyDocument = {
  id: string;
  name: string;
  pages: string[];
};

export type Citation = {
  document: string;
  documentId: string;
  page: number;
  excerpt: string;
};

export type Answer = {
  text: string;
  citations: Citation[];
  mode: 'generated' | 'excerpts';
};

const stop = new Set(
  'about after also am an and are as at be been being before but by can could did do does for from had has have how if in into is it its me my of on or our out should so than that the their them there these they this to up us was were what when where which who why will with would you your'.split(' '),
);

function tokens(text: string) {
  return text.toLowerCase().match(/[\p{L}\p{N}]+(?:[+#]+|\.[\p{L}\p{N}]+)*/gu)
    ?.filter((word) => word.length > 1 && !stop.has(word)) ?? [];
}

export type ChatSection = 'notes' | 'faq';
export type SavedDocument = { id: string; name: string; pageCount: number; hasPdf: boolean; sampleId: string | null };
export type SavedTurn = { id: string; question: string; answer: Answer };

export function isChatSection(value: unknown): value is ChatSection {
  return value === 'notes' || value === 'faq';
}

export function chunksFrom(pages: string[]) {
  return pages.flatMap((text, index) => {
    const page = text.replace(/\s+/g, ' ').trim();
    const chunks: { page: number; excerpt: string }[] = [];
    for (let offset = 0; offset < page.length; ) {
      const limit = Math.min(offset + 1000, page.length);
      const wordBoundary = page.lastIndexOf(' ', limit);
      const end = limit < page.length && wordBoundary > offset + 800 ? wordBoundary : limit;
      chunks.push({ page: index + 1, excerpt: page.slice(offset, end).trim() });
      if (end === page.length) break;
      const nextWord = page.indexOf(' ', end - 150);
      offset = nextWord > offset && nextWord < end ? nextWord + 1 : end - 150;
    }
    return chunks;
  });
}

export function compareResume(resume: string, description: string) {
  const resumeTerms = new Set(tokens(resume));
  const counts = new Map<string, number>();
  for (const term of tokens(description)) counts.set(term, (counts.get(term) ?? 0) + 1);
  const requirements = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 32).map(([term]) => term);
  const matched = requirements.filter((term) => resumeTerms.has(term));
  const missing = requirements.filter((term) => !resumeTerms.has(term));
  return { matched, missing, percent: requirements.length ? Math.round(matched.length / requirements.length * 100) : null };
}
