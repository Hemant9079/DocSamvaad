export const MAX_PDF_BYTES = 4 * 1024 * 1024;
export const MAX_PDF_PAGES = 250;
export const MAX_PDF_TEXT_CHARS = 200_000;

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
  rewrittenQuery?: string;
};

export type ChatSection = 'notes' | 'faq';

export type SavedDocument = {
  id: string;
  name: string;
  pageCount: number;
  hasPdf: boolean;
  sampleId: string | null;
  needsReindex?: boolean;
};

export type SavedTurn = { id: string; question: string; answer: Answer };

export type SavedItemKind = 'resume' | 'note';

export type SavedItemMetadata = {
  matchBefore?: number | null;
  matchAfter?: number | null;
  addedKeywords?: string[];
  sourceWorkspace?: string;
  resumeData?: unknown;
  style?: unknown;
};

export type SavedItem = {
  id: string;
  kind: SavedItemKind;
  title: string;
  content: string;
  metadata: SavedItemMetadata;
  createdAt: string;
};

export function isSavedItemKind(value: unknown): value is SavedItemKind {
  return value === 'resume' || value === 'note';
}

export function safeFileSlug(name: string, fallback = 'document'): string {
  return name.replace(/\.pdf$/i, '').replace(/\.tex$/i, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64) || fallback;
}

export type OcrReport = {
  ocrPages: number[];
  skippedPages: number[];
  ocrUnavailable: boolean;
};

export type Flashcard = {
  front: string;
  back: string;
  citation: Citation;
};

export type QuizQuestion = {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  citation: Citation;
};

export type StudyDeckKind = 'flashcards' | 'quiz';

export type StudyDeck = {
  id: string;
  kind: StudyDeckKind;
  title: string;
  items: Flashcard[] | QuizQuestion[];
  createdAt: string;
};

export type ResumeGap = {
  item: string;
  priority: 'high' | 'medium' | 'low';
  advice: string;
};

export type ResumeRewrite = {
  original: string;
  improved: string;
  reason: string;
};

export type ResumeReview = {
  summary: string;
  strengths: string[];
  gaps: ResumeGap[];
  rewrites: ResumeRewrite[];
  interviewQuestions: string[];
};

export type ResumeComparison = {
  matched: string[];
  missing: string[];
  requiredMatched: string[];
  requiredMissing: string[];
  preferredMatched: string[];
  preferredMissing: string[];
  phrasesMatched: string[];
  phrasesMissing: string[];
  percent: number | null;
};

export function isChatSection(value: unknown): value is ChatSection {
  return value === 'notes' || value === 'faq';
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function isStudyDeckKind(value: unknown): value is StudyDeckKind {
  return value === 'flashcards' || value === 'quiz';
}

export function normalizeCitationNumbers(raw: string): number[] {
  const numbers: number[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    const range = /^(\d+)\s*[-–]\s*(\d+)$/.exec(trimmed);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (start >= 1 && end >= start && end - start <= 20) {
        for (let value = start; value <= end; value++) numbers.push(value);
      } else {
        numbers.push(-1);
      }
      continue;
    }
    if (/^\d+$/.test(trimmed)) numbers.push(Number(trimmed));
  }
  return numbers;
}

/** Extracts numeric citation references such as [1], [1, 2], and [1-3]. */
export function parseCitationNumbers(text: string): number[] {
  const refs: number[] = [];
  const pattern = /\[\s*(\d+(?:\s*[-–,]\s*\d+)*)\s*\]/g;
  for (const match of text.matchAll(pattern)) {
    refs.push(...normalizeCitationNumbers(match[1]));
  }
  return refs;
}

export function hasValidCitations(text: string, maxCitation: number): boolean {
  if (maxCitation < 1) return false;
  const refs = parseCitationNumbers(text);
  return refs.length > 0 && refs.every((num) => num >= 1 && num <= maxCitation);
}

/**
 * Splits pages into overlapping chunks, preferring paragraph and sentence
 * boundaries before falling back to word boundaries.
 */
export function chunksFrom(pages: string[]) {
  const targetSize = 1000;
  const minBoundary = 680;
  const overlap = 150;

  return pages.flatMap((rawText, index) => {
    const normalized = rawText
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
    if (!normalized) return [];

    const chunks: { page: number; excerpt: string }[] = [];
    for (let offset = 0; offset < normalized.length; ) {
      const limit = Math.min(offset + targetSize, normalized.length);
      let end = limit;
      if (limit < normalized.length) {
        const window = normalized.slice(offset, limit);
        const paragraphBreak = window.lastIndexOf('\n\n');
        const lineBreak = window.lastIndexOf('\n');
        const sentenceMatches = [...window.matchAll(/[.!?](?=\s)/g)];
        const lastSentence = sentenceMatches.length ? sentenceMatches[sentenceMatches.length - 1].index + 1 : -1;
        const spaceBreak = window.lastIndexOf(' ');

        if (paragraphBreak >= minBoundary) end = offset + paragraphBreak;
        else if (lastSentence >= minBoundary) end = offset + lastSentence;
        else if (lineBreak >= minBoundary) end = offset + lineBreak;
        else if (spaceBreak >= minBoundary + 120) end = offset + spaceBreak;
      }

      const excerpt = normalized.slice(offset, end).replace(/\s+/g, ' ').trim();
      if (excerpt) chunks.push({ page: index + 1, excerpt });
      if (end >= normalized.length) break;

      const backStart = Math.max(offset + 1, end - overlap);
      const whitespaceIndex = normalized.slice(backStart, end).search(/\s/);
      const candidateOffset = whitespaceIndex >= 0 ? backStart + whitespaceIndex + 1 : backStart;
      offset = candidateOffset > offset && candidateOffset < end ? candidateOffset : backStart;
    }
    return chunks;
  });
}

const STOP_WORDS = new Set(
  ('about above across after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how if in into is it its itself just like may me more most must my nice no nor not now of off on once only or other our ours out over own per plus preferred required requirement requirements responsibility responsibilities role same shall should so some such than that the their theirs them then there these they this those through to too under until up us very was we were what when where which while who whom why will with within without work working would year years you your yours experience skill skills team strong ability knowledge familiar familiarity good understanding using used build building develop developing job title basics basic qualification qualifications proficiency proficient side manager managers implement implementation application applications modern bonus etc candidate candidates looking seeking join help ensure ensuring including related equivalent degree bachelor master hands end day days teams well high level position company remote hybrid onsite location city state country software developer developers engineer engineering development closely lifecycle scalable server optimize optimizing technology technologies interface interfaces designing logic framework frameworks performance').split(' '),
);

const ALIAS_GROUPS: string[][] = [
  ['js', 'javascript', 'ecmascript'],
  ['ts', 'typescript'],
  ['py', 'python'],
  ['postgres', 'postgresql', 'psql'],
  ['k8s', 'kubernetes'],
  ['node', 'nodejs', 'node.js'],
  ['next', 'nextjs', 'next.js'],
  ['react', 'reactjs', 'react.js'],
  ['vue', 'vuejs', 'vue.js'],
  ['mongo', 'mongodb'],
  ['aws', 'amazon web services'],
  ['gcp', 'google cloud', 'google cloud platform'],
  ['ml', 'machine learning'],
  ['dl', 'deep learning'],
  ['ai', 'artificial intelligence'],
  ['nlp', 'natural language processing'],
  ['ci cd', 'cicd', 'ci/cd', 'continuous integration'],
  ['rest', 'restful', 'rest api', 'restful api'],
  ['oop', 'object oriented', 'object-oriented'],
  ['dsa', 'data structures', 'algorithms'],
  ['dbms', 'database management'],
  ['os', 'operating systems', 'operating system'],
];

const KNOWN_PHRASES = [
  'machine learning', 'deep learning', 'natural language processing', 'computer vision',
  'artificial intelligence', 'data structures', 'system design', 'rest api', 'restful api',
  'version control', 'unit testing', 'integration testing', 'test driven development',
  'ci cd', 'continuous integration', 'continuous deployment', 'cloud computing',
  'distributed systems', 'object oriented', 'database management', 'operating systems',
  'problem solving', 'data analysis', 'data engineering', 'web development',
  'full stack', 'front end', 'back end', 'spring boot', 'react native',
  'google cloud', 'amazon web services', 'microsoft azure', 'power bi',
  'time complexity', 'agile methodology', 'design patterns', 'micro services', 'microservices',
  'api design', 'sql queries', 'state management', 'responsive design', 'prompt engineering',
  'vector database', 'semantic search', 'information retrieval', 'large language models',
];

const ALIAS_MAP = new Map<string, string>();
for (const group of ALIAS_GROUPS) {
  const canonical = group[0];
  for (const alias of group) ALIAS_MAP.set(alias, canonical);
}

function stemWord(word: string): string {
  if (word.length <= 3) return word;
  const canonical = ALIAS_MAP.get(word);
  if (canonical) return canonical;
  if (word.endsWith('ies') && word.length > 4) return word.slice(0, -3) + 'y';
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ment') && word.length > 6) return word.slice(0, -4);
  if (word.endsWith('tion') && word.length > 6) return word.slice(0, -4) + 't';
  if (word.endsWith('ers') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 4 && !/[cs]hes$|xes$|ses$|zes$/.test(word)) return word.slice(0, -1);
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1);
  return word;
}

function rawTokens(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+(?:[+#]+|\.[\p{L}\p{N}]+)*/gu)
    ?.filter((word) => word.length > 1 && !STOP_WORDS.has(word)) ?? [];
}

function normalizePhraseText(text: string): string {
  return text.toLowerCase().replace(/[-_/]+/g, ' ').replace(/\s+/g, ' ');
}

function termInResume(term: string, resumeNorm: string, resumeStems: Set<string>, resumeRaw: Set<string>): boolean {
  const lower = term.toLowerCase();
  if (lower.includes(' ')) {
    if (resumeNorm.includes(lower)) return true;
    const canonical = ALIAS_MAP.get(lower);
    if (canonical) {
      const group = ALIAS_GROUPS.find((entry) => entry[0] === canonical) ?? [];
      return group.some((alias) => alias.includes(' ') ? resumeNorm.includes(alias) : resumeRaw.has(alias));
    }
    return false;
  }
  const stem = stemWord(lower);
  if (resumeRaw.has(lower) || resumeStems.has(stem)) return true;
  const canonical = ALIAS_MAP.get(lower);
  if (canonical) {
    const group = ALIAS_GROUPS.find((entry) => entry[0] === canonical) ?? [];
    return group.some((alias) => alias.includes(' ') ? resumeNorm.includes(alias) : resumeRaw.has(alias));
  }
  return false;
}

function splitSections(description: string): { requiredText: string; preferredText: string } {
  const lines = description.split(/\r?\n/);
  let mode: 'required' | 'preferred' = 'required';
  const required: string[] = [];
  const preferred: string[] = [];

  for (const line of lines) {
    const lower = line.toLowerCase().trim();
    if (/^(nice[- ]to[- ]have|preferred|bonus|plus|optional|good to have|desired)\b/.test(lower)) {
      mode = 'preferred';
      preferred.push(line);
      continue;
    }
    if (/^(required|requirements|must[- ]have|minimum qualifications|basic qualifications|core skills|what you bring|responsibilities)\b/.test(lower)) {
      mode = 'required';
      required.push(line);
      continue;
    }
    if (mode === 'preferred' || /\b(nice to have|preferred|bonus|plus|optional)\b/.test(lower)) {
      preferred.push(line);
    } else {
      required.push(line);
    }
  }
  return { requiredText: required.join('\n'), preferredText: preferred.join('\n') };
}

export function compareResume(resume: string, description: string): ResumeComparison {
  const resumeNorm = normalizePhraseText(resume);
  const descNorm = normalizePhraseText(description);
  const resumeTokens = rawTokens(resume);
  const resumeRaw = new Set(resumeTokens);
  const resumeStems = new Set(resumeTokens.map(stemWord));

  const { requiredText, preferredText } = splitSections(description);
  const requiredNorm = normalizePhraseText(requiredText);
  const preferredNorm = normalizePhraseText(preferredText);

  // Extract multi-word phrases present in the JD.
  const phraseCandidates = new Set<string>();
  for (const phrase of KNOWN_PHRASES) {
    if (descNorm.includes(phrase)) phraseCandidates.add(phrase);
  }
  const phrases = [...phraseCandidates].slice(0, 14);
  const phraseWords = new Set(phrases.flatMap((phrase) => phrase.split(' ')));

  // Deduplicate single terms by canonical/stem form, preserving a readable label.
  const counts = new Map<string, { label: string; count: number; inPreferredOnly: boolean }>();
  const requiredStems = new Set(rawTokens(requiredText).map(stemWord));
  const preferredStems = new Set(rawTokens(preferredText).map(stemWord));

  for (const token of rawTokens(description)) {
    if (phraseWords.has(token) && phrases.some((p) => p.split(' ').includes(token))) continue;
    const key = stemWord(token);
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, {
        label: token,
        count: 1,
        inPreferredOnly: preferredStems.has(key) && !requiredStems.has(key),
      });
    }
  }

  const singleTerms = [...counts.values()]
    .sort((a, b) => Number(a.inPreferredOnly) - Number(b.inPreferredOnly) || b.count - a.count)
    .slice(0, 26);

  const requiredMatched: string[] = [];
  const requiredMissing: string[] = [];
  const preferredMatched: string[] = [];
  const preferredMissing: string[] = [];
  const phrasesMatched: string[] = [];
  const phrasesMissing: string[] = [];

  for (const phrase of phrases) {
    const hit = termInResume(phrase, resumeNorm, resumeStems, resumeRaw);
    if (hit) phrasesMatched.push(phrase);
    else phrasesMissing.push(phrase);

    const isPref = preferredNorm.includes(phrase) && !requiredNorm.includes(phrase);
    if (isPref) (hit ? preferredMatched : preferredMissing).push(phrase);
    else (hit ? requiredMatched : requiredMissing).push(phrase);
  }

  for (const entry of singleTerms) {
    const hit = termInResume(entry.label, resumeNorm, resumeStems, resumeRaw);
    if (entry.inPreferredOnly) (hit ? preferredMatched : preferredMissing).push(entry.label);
    else (hit ? requiredMatched : requiredMissing).push(entry.label);
  }

  const matched = [...requiredMatched, ...preferredMatched];
  const missing = [...requiredMissing, ...preferredMissing];
  const totalWeight = (requiredMatched.length + requiredMissing.length) * 2 + preferredMatched.length + preferredMissing.length;
  const matchedWeight = requiredMatched.length * 2 + preferredMatched.length;

  return {
    matched,
    missing,
    requiredMatched,
    requiredMissing,
    preferredMatched,
    preferredMissing,
    phrasesMatched,
    phrasesMissing,
    percent: totalWeight ? Math.round((matchedWeight / totalWeight) * 100) : null,
  };
}
