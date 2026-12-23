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

export function sourcesFor(question: string, documents: StudyDocument[]): Citation[] {
  const query = [...new Set(tokens(question))];
  if (!query.length) return [];
  const candidates = documents.flatMap((doc) => doc.pages.flatMap((page, index) => {
    const words = page.trim().split(/\s+/);
    const chunks = [];
    for (let offset = 0; offset < words.length; offset += 125) {
      const excerpt = words.slice(offset, offset + 155).join(' ').slice(0, 1450);
      const terms = new Set(tokens(excerpt));
      const matches = query.filter((term) => terms.has(term)).length;
      if (matches) chunks.push({
        citation: { document: doc.name, documentId: doc.id, page: index + 1, excerpt },
        score: matches,
      });
      if (offset + 155 >= words.length) break;
    }
    return chunks;
  })).sort((a, b) => b.score - a.score);

  const seen = new Set<string>();
  return candidates.flatMap(({ citation }) => {
    const key = JSON.stringify([citation.documentId, citation.page]);
    if (seen.has(key)) return [];
    seen.add(key);
    return [citation];
  }).slice(0, 5);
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
