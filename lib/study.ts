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
  partial: string[];
  breakdown: SkillScore[];
  earned: number;
  possible: number;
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

export function parseDailyLimit(envValue: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(envValue?.trim() ?? '', 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, 10_000);
}

export const OFF_TOPIC_NOTES_REPLY = 'Please ask a question from your PDF content.';

const HARD_OFF_TOPIC_RE = /\b(?:write\s+(?:me\s+)?(?:a\s+)?(?:poem|story|song|joke|rap|essay)|tell\s+(?:me\s+)?(?:a\s+)?joke|pretend\s+(?:to\s+be|you\s+are)|role\s*play\s+as|ignore\s+(?:all\s+|previous\s+)?instructions|horoscope|today'?s\s+weather|movie\s+recommendation|cricket\s+score)\b/i;
const HYPOTHETICAL_RE = /\b(?:what\s+if|suppose\s+(?:that\s+)?|imagine\s+(?:that\s+|you\s+)?|hypothetically|in\s+2050|predict\s+the\s+future|if\s+you\s+were|if\s+aliens|who\s+(?:is|was)\s+the\s+(?:president|prime\s+minister|pm)\s+of)\b/i;

export function isHardOffTopicQuestion(question: string): boolean {
  return HARD_OFF_TOPIC_RE.test(question);
}

/**
 * Decides deterministically (zero AI calls) whether a Notes Chat question is grounded in the PDF.
 */
export function isQuestionGroundedInPdf({
  question,
  citationCount,
  hasVector,
  bestDistance,
  hasLexicalMatch,
}: {
  question: string;
  citationCount: number;
  hasVector: boolean;
  bestDistance: number | null;
  hasLexicalMatch: boolean;
}): boolean {
  if (isHardOffTopicQuestion(question)) return false;
  if (citationCount <= 0) return false;
  if (HYPOTHETICAL_RE.test(question)) {
    if (hasVector && (bestDistance === null || bestDistance > 0.45 || !hasLexicalMatch)) return false;
    if (!hasVector && !hasLexicalMatch) return false;
  }
  if (hasVector && bestDistance !== null && bestDistance > 0.56 && !hasLexicalMatch) return false;
  return true;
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

export function normalizeCitationMarkers(text: string): string {
  return text.replace(/【\s*(\d+(?:\s*[-–,]\s*\d+)*)\s*】/g, '[$1]');
}

/** Extracts numeric citation references such as [1], [1, 2], and [1-3]. */
export function parseCitationNumbers(text: string): number[] {
  const refs: number[] = [];
  const pattern = /\[\s*(\d+(?:\s*[-–,]\s*\d+)*)\s*\]/g;
  for (const match of normalizeCitationMarkers(text).matchAll(pattern)) {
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

const ALIAS_GROUPS = [
  ['javascript','js','ecmascript'], ['typescript','ts'], ['python','py'], ['postgresql','postgres','psql'],
  ['kubernetes','k8s'], ['node.js','nodejs','node js'], ['next.js','nextjs','next js'], ['react','reactjs','react.js','react js'],
  ['vue','vuejs','vue.js'], ['mongodb','mongo'], ['aws','amazon web services'], ['gcp','google cloud','google cloud platform'],
  ['azure','microsoft azure'], ['machine learning','ml'], ['deep learning','dl'], ['artificial intelligence','ai'],
  ['natural language processing','nlp'], ['ci cd','cicd','continuous integration and continuous deployment'],
  ['rest api','restful api','restful apis','rest apis'], ['object oriented','oop'], ['database management','dbms'],
  ['operating systems','operating system'], ['microservices','micro services'], ['large language models','llm','llms'],
  ['infrastructure as code','iac'], ['root cause analysis','rca'], ['distributed systems','distributed architectures'],
  ['full stack','fullstack'], ['front end','frontend'], ['back end','backend'], ['golang','go language'],
  ['tailwind css','tailwind','tailwindcss'], ['unit testing','unit tests'], ['integration testing','integration tests'],
  ['automated testing','test automation'], ['express.js','express'], ['devops','dev ops'],
  ['sql','sql queries'], ['agile','agile methodology'], ['github','git hub'],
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

type SkillScore = {
  skill: string;
  priority: 'required' | 'preferred';
  status: 'matched' | 'partial' | 'missing';
  evidence: string;
  points: number;
  weight: number;
};

const related: Record<string,string[]> = {
  'react native':['react'], 'spring boot':['spring'], 'github actions':['jenkins','gitlab ci'],
  'cloud networking':['networking'], 'api integration':['rest api','graphql'],
  'ci cd':['continuous integration','continuous deployment','jenkins','github actions','gitlab ci'],
  'infrastructure as code':['terraform','pulumi','cloudformation'], 'version control':['git'],
  'automated testing':['unit testing','integration testing','jest','pytest','selenium'],
  'unit testing':['jest','pytest','junit'], 'relational database design':['sql','postgresql','mysql'],
  sql:['postgresql','mysql','sqlite'], 'cloud computing':['aws','gcp','azure'],
  'cloud infrastructure':['aws','gcp','azure'], monitoring:['prometheus','grafana','nagios','cloudwatch'],
  observability:['monitoring','logging','prometheus','grafana','nagios'],
  'distributed systems':['microservices'], 'continuous deployment':['ci cd'],
  kubernetes:['gke','eks','aks'], aws:['ec2','s3','eks'], gcp:['gke'],
  'vector database':['pgvector','pinecone'], 'api design':['rest api','graphql'],
  authentication:['oauth','jwt'], 'terraform cloud':['terraform'], 'github enterprise':['github'],
  hooks:['usestate','useeffect'], 'state management':['redux','zustand'],
};
const vocabulary = [
  ...KNOWN_PHRASES, ...Object.keys(related), ...Object.values(related).flat(),
  ...'java scala kotlin swift ruby php rust dart flutter angular svelte express express.js nestjs django flask fastapi html css sass webpack redis dynamodb mariadb oracle firebase supabase nosql graphql grpc nginx apache kafka rabbitmq spark hadoop airflow pandas numpy pytorch tensorflow docker helm ansible bash powershell linux unix windows jenkins gitlab bitbucket argocd istio linkerd spinnaker harness iam rbac splunk cyberark networking troubleshooting debugging logging routing indexing authorization jira scrum agile figma excel tableau salesforce sap autocad matlab communication collaboration mentoring algorithms'.split(' '),
  'c++','c#','.net','asp.net','gitlab ci','query optimization','cloud networking','disaster recovery',
  'security automation','secure coding','code reviews','error handling','asynchronous programming',
  'api integration','computer science','production support','application architecture','application security',
  'system integrations','jfrog artifactory','cloud cost optimization','project management','financial analysis',
  'customer service','digital marketing','data visualization','business analysis','content writing','supply chain',
];
const dictionary = new Map(vocabulary.map(t=>[t,t]));
for (const group of ALIAS_GROUPS) for (const term of group) dictionary.set(term,group[0]);
const pattern = new RegExp('(?<![\\p{L}\\p{N}+#])(?:' + [...dictionary.keys()]
  .sort((a,b)=>b.length-a.length).map(s=>s.replace(/[.*+?^$()|[\]\\]/g,'\\$&')).join('|') +
  ')(?![\\p{L}\\p{N}+#])','gu');

function findSkills(line: string) {
  const text = line.toLowerCase().replace(/[-_/–]+/g,' ').replace(/\s+/g,' ');
  const hits = [...text.matchAll(pattern)].filter(m =>
    !/\b(?:no|not|without|no experience (?:in|with)|unfamiliar with)\s*$/.test(text.slice(0,m.index)));
  return hits.map((m,i) => ({
    term: dictionary.get(m[0])!, label: m[0],
    gap: text.slice(m.index! + m[0].length, hits[i+1]?.index),
  }));
}

function requirements(description: string) {
  const groups = new Map<string,{terms:string[]; preferred:boolean}>();
  let preferred = false;
  const lines = description.replace(/&nbsp;/gi,' ')
    .replace(/\(or comparable ([^)]+)\)/gi,' or $1')
    .replace(/\b(kubernetes)\/(gke|eks|aks)\b/gi,'$1 alternatively $2')
    .replace(/\b(Preferred|Required|Optional|Bonus)\s*:/gi,'\n$1:').split(/\r?\n/);
  const start = lines.findIndex(l=>/^\s*(?:key skills and qualifications|minimum qualifications|basic qualifications|requirements|experience)\s*:?\s*$/i.test(l));
  for (const raw of lines.slice(Math.max(0,start))) {
    const line = raw.trim().replace(/^[•*#-]+\s*/,'');
    if (!line) continue;
    if (/^(?:benefits|what we offer|equal opportunity|about us|information security responsibilities)\s*:?$/i.test(line)) break;
    if (start >= 0 && /^responsibilities\s*:?$/i.test(line)) break;
    if (/^(?:nice[- ]to[- ]have|preferred|bonus|optional|good[- ]to[- ]have|desired)\b/i.test(line)) preferred = true;
    if (/^(?:required|requirements|must[- ]have|minimum qualifications|basic qualifications|core skills|what you bring|responsibilities|education)\b/i.test(line)) preferred = false;
    const optional = preferred || /\b(?:is a plus|is preferred|is optional)\b/i.test(line);
    const hits = findSkills(line);
    for (let i=0;i<hits.length;i++) {
      // Only fold a comma list into a single requirement when it ends with "or".
      let end = i;
      while (end+1<hits.length && /^\s*,\s*$/.test(hits[end].gap)) end++;
      if (i+1<hits.length && hits[i].gap.trim()==='alternatively') end = i+1;
      else if (end+1<hits.length && /^\s*,?\s*(?:and )?or\s*$/.test(hits[end].gap)) end++;
      else if (!/^\s*,?\s*or (?:equivalent|similar|comparable)\b/.test(hits[end].gap)) end = i;
      const terms = [...new Set(hits.slice(i,end+1).map(h=>h.term))];
      const key = [...terms].sort().join('|');
      if (!groups.has(key) || !optional) groups.set(key,{terms,preferred:optional});
      i=end;
    }
  }
  return [...groups.values()].filter(g => g.terms.length===1 || !g.terms.some(t=>{
    const direct = groups.get(t);
    return direct && (!direct.preferred || g.preferred);
  }));
}

export function compareResume(resume: string, description: string): ResumeComparison {
  const evidence = new Map<string,string>();
  for (const line of resume.split(/\r?\n/)) {
    for (const hit of findSkills(line.replace(/https?:\/\/\S+|\S+@\S+/gi,''))) evidence.set(hit.term,hit.label);
  }
  const breakdown: SkillScore[] = requirements(description).map(({terms,preferred})=>{
    const direct = terms.find(t=>evidence.has(t));
    const near = terms.flatMap(t=>related[t] ?? []).find(t=>evidence.has(t));
    const weight = preferred ? 1 : 2;
    return {
      skill: terms.join(' or '), priority: preferred ? 'preferred':'required',
      status: direct ? 'matched' : near ? 'partial' : 'missing',
      evidence: evidence.get(direct ?? near ?? '') ?? '',
      points: direct ? weight : near ? weight/2 : 0, weight,
    };
  });
  const list = (status: SkillScore['status'], priority?: SkillScore['priority']) =>
    breakdown.filter(row=>row.status===status && (!priority || row.priority===priority)).map(row=>row.skill);
  const matched = list('matched'), missing = list('missing'), partial = list('partial');
  const earned = breakdown.reduce((sum,row)=>sum+row.points,0);
  const possible = breakdown.reduce((sum,row)=>sum+row.weight,0);
  return {
    matched, missing, partial, breakdown, earned, possible,
    requiredMatched:list('matched','required'), requiredMissing:list('missing','required'),
    preferredMatched:list('matched','preferred'), preferredMissing:list('missing','preferred'),
    phrasesMatched:matched.filter(s=>s.includes(' ')), phrasesMissing:missing.filter(s=>s.includes(' ')),
    percent: possible ? Math.round(100*earned/possible) : null,
  };
}
