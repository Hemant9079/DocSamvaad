export type ResumeFontFamily = 'serif' | 'sans';
export type ResumeHeaderAlign = 'left' | 'center';
export type ResumeSpacing = 'compact' | 'normal';
export type ResumeSize = '9pt' | '10pt' | '11pt';
export type ResumePageSize = 'a4' | 'letter';

export type ResumeStyle = {
  accentColor: string; // #RRGGBB (name, headings, rules, skill labels, titles)
  linkColor?: string; // #RRGGBB (hyperlinks — defaults to accentColor if unset)
  fontFamily: ResumeFontFamily;
  fontSize: ResumeSize;
  headerAlign: ResumeHeaderAlign;
  spacing: ResumeSpacing;
  pageSize?: ResumePageSize;
  marginX?: number; // pt
  marginTop?: number; // pt
};

export const DEFAULT_RESUME_STYLE: ResumeStyle = {
  accentColor: '#483A92',
  linkColor: '#2E3092',
  fontFamily: 'serif',
  fontSize: '10pt',
  headerAlign: 'left',
  spacing: 'normal',
  pageSize: 'a4',
  marginX: 43.2,
  marginTop: 28.2,
};

export const ACCENT_PRESETS = [
  { label: 'Indigo (CV)', value: '#483A92' },
  { label: 'Slate Navy', value: '#353B7A' },
  { label: 'Classic Black', value: '#111827' },
  { label: 'Deep Blue', value: '#1E3A8A' },
  { label: 'Forest Green', value: '#14532D' },
  { label: 'Burgundy', value: '#7F1D1D' },
];

export type ResumeContact = {
  label: string;
  value: string;
  url?: string;
};

export type ResumeSkillRow = {
  category: string;
  items: string;
};

export type ResumeLink = {
  label: string;
  url?: string;
};

export type ResumeEntry = {
  title: string;
  subtitle?: string;
  location?: string;
  date?: string;
  links?: ResumeLink[];
  bullets: string[];
  techStack?: string;
};

export type ResumeSection =
  | { kind: 'skills'; heading: string; skills: ResumeSkillRow[] }
  | { kind: 'entries'; heading: string; entries: ResumeEntry[] };

export type StructuredResume = {
  name: string;
  contacts: ResumeContact[];
  summary?: string;
  sections: ResumeSection[];
};

export function normalizeHexColor(value: unknown, fallback = '#483A92'): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return '#' + trimmed.toUpperCase();
  return fallback;
}

export function normalizeResumeStyle(input?: Partial<ResumeStyle> | null): ResumeStyle {
  const accentColor = normalizeHexColor(input?.accentColor, DEFAULT_RESUME_STYLE.accentColor);
  const linkColor = input?.linkColor ? normalizeHexColor(input.linkColor, accentColor) : accentColor;
  const marginX = typeof input?.marginX === 'number' && Number.isFinite(input.marginX)
    ? Math.max(24, Math.min(60, input.marginX))
    : DEFAULT_RESUME_STYLE.marginX;
  const marginTop = typeof input?.marginTop === 'number' && Number.isFinite(input.marginTop)
    ? Math.max(20, Math.min(54, input.marginTop))
    : DEFAULT_RESUME_STYLE.marginTop;

  return {
    accentColor,
    linkColor,
    fontFamily: input?.fontFamily === 'sans' ? 'sans' : 'serif',
    fontSize: input?.fontSize === '9pt' || input?.fontSize === '11pt' ? input.fontSize : '10pt',
    headerAlign: input?.headerAlign === 'center' ? 'center' : 'left',
    spacing: input?.spacing === 'compact' ? 'compact' : 'normal',
    pageSize: input?.pageSize === 'letter' ? 'letter' : 'a4',
    marginX,
    marginTop,
  };
}

export type RichTextSegment = { text: string; bold: boolean };

/** Splits inline **bold** markers into plain/bold segments without leaving stray asterisks. */
export function parseInlineBold(text: string): RichTextSegment[] {
  const segments: RichTextSegment[] = [];
  const regex = /\*\*([^*]+?)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: text.slice(lastIndex, match.index), bold: false });
    }
    if (match[1]) {
      segments.push({ text: match[1], bold: true });
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), bold: false });
  }
  return segments.length ? segments : [{ text, bold: false }];
}

export function stripInlineBold(text: string): string {
  return text.replace(/\*\*([^*]+?)\*\*/g, '$1');
}

export function escapeLatex(text: string): string {
  return text
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/&/g, '\\&')
    .replace(/%/g, '\\%')
    .replace(/\$/g, '\\$')
    .replace(/#/g, '\\#')
    .replace(/_/g, '\\_')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}')
    .replace(/→/g, '$\\rightarrow$')
    .replace(/[–—]/g, '--');
}

/** Escapes LaTeX while converting inline **bold** spans into \textbf{...}. */
export function escapeLatexRich(text: string): string {
  return parseInlineBold(text)
    .map((seg) => (seg.bold ? `\\textbf{${escapeLatex(seg.text)}}` : escapeLatex(seg.text)))
    .join('');
}

function safeUrl(raw?: string): string | undefined {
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

function renderLatexLink(label: string, url?: string): string {
  const valid = safeUrl(url);
  if (valid) {
    return `\\href{${valid.replace(/[%#]/g, (ch) => '\\' + ch)}}{${escapeLatex(label)}}`;
  }
  return `\\textcolor{linkcolor}{${escapeLatex(label)}}`;
}

export function numericFontSize(size: ResumeSize): number {
  return size === '9pt' ? 9 : size === '11pt' ? 11 : 10;
}

const BROKEN_SUFFIX_RE = /^(?:niques?|ques?|grated|grating|gration|mentation|tion|tions|ment|ments|ability|ization|formance|cation|cations|tecture|agement|rithm|rithms|covery|opment|mented|sioning|uration|lining|tering|toring|nologies|nology|tributed|pelines?|elines?|tinuous|tomated|tomation|egration|dation|erence|erences|tistics|encies|ency|ances?|ences?)$/;
const BROKEN_ING_STEM_RE = /(?:brows|develop|debugg|monitor|optimiz|manag|configur|deploy|process|index|scrap|search|render|stream|pars|validat|updat|generat|format|highlight|tailor|architect|provision|automat|integrat|orchestrat|schedul|comput|fetch|achiev|improv|enhanc|increas|reduc|implement|verif)$/i;
const COMPOUND_PREFIX_RE = /^(?:self|well|decision|role|problem|time|user|data|long|short|high|low|full|cross|multi|real|auto|pre|post|non|co|re|over|under|ever|hard|fast|slow|free|open|load|cloud)$/i;

export function stripTechStackPrefix(value?: string): string | undefined {
  if (!value) return undefined;
  const cleaned = value.replace(/^(?:\*\*\s*)?(?:tech\s*stack\s*:?\s*(?:\*\*)?\s*)+/i, '').replace(/^\*+\s*/, '').trim();
  return cleaned || undefined;
}

export function repairBrokenHyphens(text: string): string {
  return text
    .replace(/\u00ad[ \t]*\r?\n?[ \t]*/g, '')
    .replace(/([a-z]{3,})-[ \t]*(?:\r?\n[ \t]*|[ \t]+)([a-z]{3,})\b/g, (whole, left: string, right: string) => {
      if (BROKEN_SUFFIX_RE.test(right)) return left + right;
      if (right === 'ing' && !COMPOUND_PREFIX_RE.test(left) && BROKEN_ING_STEM_RE.test(left)) return left + right;
      if (/^(?:based|driven|level|time|end|side|first|scale|ready|friendly|source|party|stack|agent|term|step|line|page|word|tier|node|cloud|native|first)$/.test(right)) {
        return left + '-' + right;
      }
      return whole;
    });
}

export function normalizeEntryLayout(entry: ResumeEntry, sectionHeading: string): ResumeEntry {
  const isEducation = /education|academic/i.test(sectionHeading) || Boolean(entry.location && entry.subtitle);
  const isCert = /certif/i.test(sectionHeading);

  let title = entry.title;
  let location = entry.location?.trim() || undefined;
  let subtitle = entry.subtitle?.trim() || undefined;
  const links = entry.links ? [...entry.links] : [];
  let bullets = entry.bullets.map((b) => repairBrokenHyphens(b));

  if (isEducation && !location) {
    const splitMatch = title.match(/^(.+?\b(?:University|Institute|College|School|Academy|Polytechnic))\s+([A-Z][A-Za-z.\s-]{1,40},\s*[A-Z][A-Za-z.\s-]{1,40})$/);
    if (splitMatch) {
      title = splitMatch[1].trim();
      location = splitMatch[2].trim();
    }
  }

  if (subtitle) {
    subtitle = repairBrokenHyphens(subtitle);
  }

  if (subtitle && /^(certificate|credential|verify|github|live|demo)(\s*\|\s*(certificate|credential|verify|github|live|demo))*$/i.test(subtitle)) {
    for (const label of subtitle.split('|').map((s) => s.trim()).filter(Boolean)) {
      if (!links.some((l) => l.label.toLowerCase() === label.toLowerCase())) {
        links.push({ label });
      }
    }
    subtitle = undefined;
  }

  if (isEducation && bullets.length > 0) {
    const joined = bullets.join('; ').trim();
    subtitle = subtitle ? `${subtitle} - ${joined}` : joined;
    bullets = [];
  }

  const techStack = stripTechStackPrefix(entry.techStack ? repairBrokenHyphens(entry.techStack) : undefined);

  if (isCert && bullets.length === 1 && bullets[0].length < 110 && !techStack) {
    bullets = [];
  }

  return {
    ...entry,
    title,
    location,
    subtitle,
    links: links.length ? links : undefined,
    bullets,
    techStack,
  };
}

/**
 * Deterministically renders structured resume data matching GeneralCV.pdf's exact pdfTeX layout:
 * A4 paper, 0.60in horizontal / 0.39in top margins, #483A92 accent + #2E3092 links,
 * 24.8pt name, 12pt bold uppercase headings with colored \hrule, 10pt body, 14pt skills rows.
 */
export function renderResumeLatex(data: StructuredResume, rawStyle?: Partial<ResumeStyle>): string {
  const style = normalizeResumeStyle(rawStyle);
  const accentHex = style.accentColor.slice(1);
  const linkHex = (style.linkColor ?? style.accentColor).slice(1);
  const compact = style.spacing === 'compact';
  const paper = style.pageSize === 'letter' ? 'letterpaper' : 'a4paper';
  const marginX = `${(style.marginX ?? 43.2).toFixed(1)}pt`;
  const marginTop = `${(style.marginTop ?? 28.2).toFixed(1)}pt`;
  const marginBottom = compact ? '28pt' : '36pt';
  const docSize = style.fontSize === '9pt' ? '10pt' : style.fontSize;
  const sectionTopSpace = compact ? '8pt' : '11.5pt';
  const sectionBottomSpace = compact ? '3pt' : '4.5pt';
  const itemSep = compact ? '0.5pt' : '1.5pt';
  const entryGap = compact ? '3.5pt' : '6pt';
  const bodySizeCmd = style.fontSize === '9pt' ? '\\small' : '';
  const fontPackages = style.fontFamily === 'sans'
    ? '\\usepackage[scaled=0.92]{helvet}\n\\renewcommand{\\familydefault}{\\sfdefault}'
    : '\\usepackage{lmodern}';

  const lines: string[] = [
    `\\documentclass[${docSize},${paper}]{article}`,
    '\\usepackage[T1]{fontenc}',
    '\\usepackage[utf8]{inputenc}',
    fontPackages,
    `\\usepackage[left=${marginX},right=${marginX},top=${marginTop},bottom=${marginBottom}]{geometry}`,
    '\\usepackage{xcolor}',
    '\\usepackage{enumitem}',
    '\\usepackage{tabularx}',
    `\\definecolor{accent}{HTML}{${accentHex}}`,
    `\\definecolor{linkcolor}{HTML}{${linkHex}}`,
    '\\definecolor{bodytext}{HTML}{000000}',
    '\\usepackage[colorlinks=true,urlcolor=linkcolor,linkcolor=linkcolor]{hyperref}',
    '\\pagestyle{empty}',
    '\\setlength{\\parindent}{0pt}',
    '\\setlength{\\parskip}{0pt}',
    '\\setlength{\\tabcolsep}{0pt}',
    '\\newcommand{\\cvsection}[1]{%',
    `  \\par\\vspace{${sectionTopSpace}}%`,
    '  {\\color{accent}\\fontsize{12}{14}\\selectfont\\textbf{\\MakeUppercase{#1}}}\\par\\vspace{2pt}%',
    `  {\\color{accent}\\hrule height 0.6pt}\\vspace{${sectionBottomSpace}}%`,
    '}',
    '\\begin{document}',
    '\\color{bodytext}',
    ...(bodySizeCmd ? [bodySizeCmd] : []),
  ];

  // Header
  if (style.headerAlign === 'center') {
    lines.push('\\begin{center}');
    lines.push(`{\\color{accent}\\fontsize{24.8}{29}\\selectfont ${escapeLatex(data.name)}}`);
    if (data.contacts.length) {
      const contactLine = data.contacts
        .map((c) => `${escapeLatex(c.label)}: ${renderLatexLink(c.value, c.url ?? c.value)}`)
        .join(' \\enspace|\\enspace ');
      lines.push(`\\\\[5pt]${contactLine}`);
    }
    lines.push('\\end{center}');
  } else {
    lines.push(`{\\color{accent}\\fontsize{24.8}{29}\\selectfont ${escapeLatex(data.name)}}\\par\\vspace{5pt}`);
    if (data.contacts.length) {
      const leftContacts: ResumeContact[] = [];
      const rightContacts: ResumeContact[] = [];
      data.contacts.forEach((contact, idx) => {
        if (idx % 2 === 0) leftContacts.push(contact);
        else rightContacts.push(contact);
      });
      const rows = Math.max(leftContacts.length, rightContacts.length);
      lines.push('{\\renewcommand{\\arraystretch}{1.12}%');
      lines.push('\\begin{tabularx}{\\textwidth}{@{}X r@{}}');
      for (let i = 0; i < rows; i += 1) {
        const left = leftContacts[i]
          ? `${escapeLatex(leftContacts[i].label)}: ${renderLatexLink(leftContacts[i].value, leftContacts[i].url ?? leftContacts[i].value)}`
          : '';
        const right = rightContacts[i]
          ? `${escapeLatex(rightContacts[i].label)}: ${renderLatexLink(rightContacts[i].value, rightContacts[i].url ?? rightContacts[i].value)}`
          : '';
        lines.push(`${left} & ${right} \\\\`);
      }
      lines.push('\\end{tabularx}}\\par');
    }
  }

  if (data.summary?.trim()) {
    lines.push('\\cvsection{Summary}');
    lines.push(`${escapeLatexRich(data.summary.trim())}\\par`);
  }

  for (const section of data.sections) {
    lines.push(`\\cvsection{${escapeLatex(section.heading)}}`);
    if (section.kind === 'skills') {
      lines.push(`{\\renewcommand{\\arraystretch}{${compact ? '1.08' : '1.18'}}%`);
      lines.push('\\begin{tabular}{@{}p{0.277\\textwidth} p{0.723\\textwidth}@{}}');
      for (const row of section.skills) {
        lines.push(
          `\\textbullet\\ \\textcolor{accent}{\\textbf{${escapeLatex(row.category)}:}} & ${escapeLatex(row.items)} \\\\`,
        );
      }
      lines.push('\\end{tabular}}\\par');
      continue;
    }

    const isEducationSection = /education|academic/i.test(section.heading);
    const normalizedEntries = section.entries.map((entry) => normalizeEntryLayout(entry, section.heading));

    for (let idx = 0; idx < normalizedEntries.length; idx += 1) {
      const entry = normalizedEntries[idx];
      const linkSuffix = entry.links?.length
        ? ' \\textbar\\ ' + entry.links.map((link) => renderLatexLink(link.label, link.url)).join(' \\textbar\\ ')
        : '';
      const isEducationEntry = isEducationSection || Boolean(entry.location && entry.subtitle);

      if (isEducationEntry) {
        lines.push(`\\noindent\\textcolor{accent}{\\textbf{${escapeLatex(entry.title)}}}${linkSuffix}\\hfill ${escapeLatex(entry.location ?? '')}\\par`);
        if (entry.subtitle || entry.date) {
          lines.push(`\\noindent ${escapeLatex(entry.subtitle ?? '')}\\hfill ${escapeLatex(entry.date ?? '')}\\par`);
        }
      } else {
        const titlePart = `\\textcolor{accent}{\\textbf{${escapeLatex(entry.title)}}}${linkSuffix}`;
        const datePart = entry.date ? escapeLatex(entry.date) : '';
        if (entry.subtitle && !entry.bullets.length && !entry.techStack) {
          lines.push(`\\noindent ${titlePart} -- ${escapeLatex(entry.subtitle)}\\hfill ${datePart}\\par`);
        } else {
          lines.push(`\\noindent ${titlePart}\\hfill ${datePart}\\par`);
          if (entry.subtitle) {
            lines.push(`\\textit{${escapeLatex(entry.subtitle)}}\\par`);
          }
        }
      }

      if (entry.bullets.length || entry.techStack?.trim()) {
        lines.push(`\\begin{itemize}[leftmargin=1.35em,itemsep=${itemSep},topsep=2pt,parsep=0pt,partopsep=0pt]`);
        for (const bullet of entry.bullets) {
          lines.push(`  \\item ${escapeLatexRich(bullet)}`);
        }
        if (entry.techStack?.trim()) {
          lines.push(`  \\item \\textbf{Tech Stack:} ${escapeLatexRich(entry.techStack.trim())}`);
        }
        lines.push('\\end{itemize}');
      }

      if (idx < normalizedEntries.length - 1) {
        const hasBody = entry.bullets.length > 0 || Boolean(entry.techStack?.trim()) || isEducationEntry;
        lines.push(`\\vspace{${hasBody ? entryGap : compact ? '1.5pt' : '2.5pt'}}`);
      }
    }
  }

  lines.push('\\end{document}');
  return lines.join('\n') + '\n';
}

export function structuredResumeToPlainText(data: StructuredResume): string {
  const parts: string[] = [data.name];
  if (data.contacts.length) parts.push(data.contacts.map((c) => `${c.label}: ${c.value}`).join(' | '));
  if (data.summary) parts.push(stripInlineBold(data.summary));
  for (const section of data.sections) {
    parts.push(section.heading);
    if (section.kind === 'skills') {
      for (const row of section.skills) parts.push(`${row.category}: ${stripInlineBold(row.items)}`);
    } else {
      for (const entry of section.entries) {
        parts.push([entry.title, entry.subtitle, entry.location, entry.date].filter(Boolean).join(' - '));
        for (const bullet of entry.bullets) parts.push(stripInlineBold(bullet));
        if (entry.techStack) parts.push('Tech Stack: ' + stripInlineBold(entry.techStack));
      }
    }
  }
  return parts.join('\n');
}

function formatKeywordLabel(keyword: string): string {
  const lower = keyword.trim().toLowerCase();
  const pretty: Record<string, string> = {
    'ci cd': 'CI/CD',
    'ci/cd': 'CI/CD',
    'aws': 'AWS',
    'gcp': 'GCP',
    'sql': 'SQL',
    'nosql': 'NoSQL',
    'rest api': 'REST API',
    'restful api': 'RESTful API',
    'api': 'API',
    'html': 'HTML',
    'css': 'CSS',
    'js': 'JavaScript',
    'ts': 'TypeScript',
    'ui': 'UI',
    'ux': 'UX',
    'ai': 'AI',
    'ml': 'ML',
    'nlp': 'NLP',
    'llm': 'LLM',
    'oop': 'OOP',
    'dsa': 'DSA',
    'dbms': 'DBMS',
    'os': 'OS',
    'cn': 'CN',
    'nextjs': 'Next.js',
    'next.js': 'Next.js',
    'nodejs': 'Node.js',
    'node.js': 'Node.js',
    'reactjs': 'React.js',
    'graphql': 'GraphQL',
    'postgresql': 'PostgreSQL',
    'mongodb': 'MongoDB',
    'mysql': 'MySQL',
  };
  if (pretty[lower]) return pretty[lower];
  return keyword
    .trim()
    .split(/\s+/)
    .map((word) => word.length <= 2 ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

function keywordPresentInText(text: string, keyword: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[-_/]+/g, ' ').replace(/\s+/g, ' ');
  const haystack = norm(text);
  const needle = norm(keyword);
  if (!needle) return true;
  if (haystack.includes(needle)) return true;
  if (needle === 'ci cd' && haystack.includes('cicd')) return true;
  return false;
}

export type ClassifiedSkillCategory = {
  targetCategory: string;
  matchRegex: RegExp;
  skip?: boolean;
};

/**
 * Classifies a missing JD keyword into the most accurate Skills category —
 * creating a new category row if needed, and skipping non-skill boilerplate words
 * so technical keywords never get dumped into "Soft Skills".
 */
export function classifySkillKeyword(rawKeyword: string): ClassifiedSkillCategory {
  const kw = rawKeyword.toLowerCase().replace(/[-_/]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!kw || /^(remote|hybrid|onsite|city|state|country|location|closely|lifecycle|developer|developers|software|managers?|job|title|role|candidate|plus|bonus|server|optimize|scalable)$/.test(kw)) {
    return { targetCategory: 'Skipped (not a skill)', matchRegex: /$^/, skip: true };
  }
  if (/\b(python|java|javascript|typescript|c\+\+|c#|golang|go|rust|sql|ruby|php|kotlin|swift|bash|shell|scala|dart|r programming|html5?|css3?)\b/.test(kw)) {
    return { targetCategory: 'Languages', matchRegex: /language/i };
  }
  if (/\b(mysql|postgres|postgresql|psql|mongo|mongodb|redis|sqlite|oracle|dynamodb|cassandra|elasticsearch|firebase|supabase|prisma|nosql|databases?|relational|rdbms)\b/.test(kw)) {
    return { targetCategory: 'Databases', matchRegex: /database|db\b/i };
  }
  if (/\b(docker|kubernetes|k8s|containerization|containers?|jenkins|terraform|ansible|nagios|nginx|ci cd|cicd|continuous integration|continuous deployment|aws|gcp|google cloud|azure|cloud|devops|github actions|gitlab ci|helm|prometheus|grafana)\b/.test(kw)) {
    return { targetCategory: 'Cloud & DevOps', matchRegex: /devops|cloud|infra/i };
  }
  if (/\b(testing|unit testing|integration testing|jest|cypress|playwright|selenium|pytest|junit|tdd|qa|security|oauth|jwt|owasp|authentication|authorization|ssl|tls|rbac|encryption)\b/.test(kw)) {
    return { targetCategory: 'Testing & Security', matchRegex: /test|security|qa\b/i };
  }
  if (/\b(react|reactjs|react\.js|next|nextjs|next\.js|vue|angular|node|nodejs|node\.js|express|spring|spring boot|django|flask|fastapi|tailwind|bootstrap|redux|framer motion|jquery|graphql|rest|restful|api design|apis?|responsive)\b/.test(kw)) {
    return { targetCategory: 'Frameworks & Libraries', matchRegex: /framework|librar|web|markup/i };
  }
  if (/\b(microservices?|system design|distributed systems?|event driven|message queue|kafka|rabbitmq|load balancing|caching|architecture|design patterns?|mvc|serverless|front end|back end|full stack|web development)\b/.test(kw)) {
    return { targetCategory: 'Architecture & Concepts', matchRegex: /architect|concept|system design/i };
  }
  if (/\b(machine learning|deep learning|nlp|llm|rag|pgvector|langchain|langgraph|tensorflow|pytorch|scikit|pandas|numpy|data analysis|gemini|openai|ai\b|ml\b)\b/.test(kw)) {
    return { targetCategory: 'AI & ML', matchRegex: /\bai\b|\bml\b|machine learning|data science/i };
  }
  if (/\b(git|github|gitlab|bitbucket|postman|jira|figma|vs code|version control|linux|vercel|render|npm|yarn|pnpm|webpack|vite|maven|gradle)\b/.test(kw)) {
    return { targetCategory: 'Tools & Platforms', matchRegex: /tool|platform/i };
  }
  if (/\b(dbms|operating systems?|os\b|computer networks?|cn\b|oop|oops|dsa|data structures?|algorithms?|concurrency|multithreading|networking)\b/.test(kw)) {
    return { targetCategory: 'Core CS Fundamentals', matchRegex: /core|fundamental/i };
  }
  if (/\b(communication|leadership|teamwork|team player|problem solving|time management|adaptability|collaboration|mentoring|agile|scrum|analytical|ownership|critical thinking)\b/.test(kw)) {
    return { targetCategory: 'Soft Skills', matchRegex: /soft skill/i };
  }
  return { targetCategory: 'Additional Technical Skills', matchRegex: /additional technical|other technical|technical skill/i };
}

export type PlannedSkillGroup = {
  category: string;
  items: string[];
  isNewCategory: boolean;
  skipped?: boolean;
};

/** Groups selected keywords by destination Skills category before editing the CV. */
export function planSkillPlacements(
  existingCategories: string[],
  selectedKeywords: string[],
): PlannedSkillGroup[] {
  const cleaned = [...new Set(selectedKeywords.map((k) => k.trim()).filter(Boolean))];
  const groups = new Map<string, PlannedSkillGroup>();

  for (const rawKw of cleaned) {
    const info = classifySkillKeyword(rawKw);
    const label = formatKeywordLabel(rawKw);
    if (info.skip) {
      const key = '__skipped__';
      const existing = groups.get(key) ?? { category: 'Skipped (not a skill)', items: [], isNewCategory: false, skipped: true };
      existing.items.push(rawKw);
      groups.set(key, existing);
      continue;
    }
    const matchedCategory = existingCategories.find((cat) => info.matchRegex.test(cat));
    const category = matchedCategory ?? info.targetCategory;
    const isNewCategory = !matchedCategory;
    const existing = groups.get(category) ?? { category, items: [], isNewCategory };
    if (!existing.items.some((item) => item.toLowerCase() === label.toLowerCase())) {
      existing.items.push(label);
    }
    groups.set(category, existing);
  }
  return [...groups.values()];
}

/**
 * Guarantees every genuine student-selected skill keyword appears in the right Skills category,
 * creating new category rows (e.g. Databases, Cloud & DevOps, Testing & Security) when needed
 * instead of dumping technical keywords into Soft Skills.
 */
export function ensureSelectedKeywordsIncluded(
  data: StructuredResume,
  selectedKeywords: string[],
): { resumeData: StructuredResume; addedKeywords: string[]; autoInserted: string[]; createdCategories: string[]; skippedKeywords: string[] } {
  const cleaned = [...new Set(selectedKeywords.map((k) => k.trim()).filter(Boolean))];
  if (!cleaned.length) {
    return { resumeData: data, addedKeywords: [], autoInserted: [], createdCategories: [], skippedKeywords: [] };
  }

  const currentText = structuredResumeToPlainText(data);
  const sections: ResumeSection[] = data.sections.map((section) => (
    section.kind === 'skills'
      ? { ...section, skills: section.skills.map((row) => ({ ...row })) }
      : { ...section, entries: section.entries.map((entry) => ({ ...entry, bullets: [...entry.bullets] })) }
  ));

  const autoInserted: string[] = [];
  const createdCategories: string[] = [];
  const skippedKeywords: string[] = [];
  const addedKeywords: string[] = [];

  const validKeywords: string[] = [];
  for (const rawKw of cleaned) {
    if (classifySkillKeyword(rawKw).skip) {
      skippedKeywords.push(rawKw);
      continue;
    }
    validKeywords.push(rawKw);
    addedKeywords.push(formatKeywordLabel(rawKw));
  }

  const missingNow = validKeywords.filter((kw) => !keywordPresentInText(currentText, kw));

  if (missingNow.length > 0) {
    let skillsSection = sections.find((s): s is Extract<ResumeSection, { kind: 'skills' }> => s.kind === 'skills');
    if (!skillsSection) {
      skillsSection = { kind: 'skills', heading: 'Skills', skills: [] };
      sections.unshift(skillsSection);
    }

    for (const rawKw of missingNow) {
      const info = classifySkillKeyword(rawKw);
      const label = formatKeywordLabel(rawKw);
      let row = skillsSection.skills.find((r) => info.matchRegex.test(r.category));
      if (!row) {
        row = { category: info.targetCategory, items: '' };
        // Keep Soft Skills at the bottom of the Skills section for clean CV readability.
        const softIdx = skillsSection.skills.findIndex((r) => /soft skill/i.test(r.category));
        if (softIdx >= 0 && info.targetCategory !== 'Soft Skills') {
          skillsSection.skills.splice(softIdx, 0, row);
        } else {
          skillsSection.skills.push(row);
        }
        createdCategories.push(info.targetCategory);
      }
      row.items = row.items.trim() ? `${row.items.trim().replace(/,\s*$/, '')}, ${label}` : label;
      autoInserted.push(`${label} (${row.category})`);
    }
  }

  return {
    resumeData: { ...data, sections },
    addedKeywords,
    autoInserted,
    createdCategories,
    skippedKeywords,
  };
}

export function validateStructuredResume(raw: unknown): StructuredResume | null {
  if (!raw || typeof raw !== 'object') return null;
  const root = Array.isArray(raw) ? raw[0] : raw;
  if (!root || typeof root !== 'object') return null;
  const container = root as Record<string, unknown>;
  const candidate = (container.resume && typeof container.resume === 'object' ? container.resume : container) as Partial<StructuredResume>;
  if (typeof candidate.name !== 'string' || !candidate.name.trim()) return null;

  const contacts: ResumeContact[] = Array.isArray(candidate.contacts)
    ? candidate.contacts
      .filter((c) => c && typeof c.label === 'string' && typeof c.value === 'string' && c.value.trim())
      .map((c) => ({
        label: c.label.trim().slice(0, 30),
        value: c.value.trim().slice(0, 120),
        url: typeof c.url === 'string' && c.url.trim() ? c.url.trim().slice(0, 240) : undefined,
      }))
      .slice(0, 8)
    : [];

  const sections: ResumeSection[] = [];
  for (const sec of Array.isArray(candidate.sections) ? candidate.sections : []) {
    if (!sec || typeof sec.heading !== 'string' || !sec.heading.trim()) continue;
    const heading = sec.heading.trim().slice(0, 60);
    const kind = typeof sec.kind === 'string' ? sec.kind.toLowerCase().trim() : '';
    const rawSkills = (sec as { skills?: unknown }).skills;
    const rawEntries = (sec as { entries?: unknown }).entries;
    if ((kind === 'skills' || (!kind && Array.isArray(rawSkills))) && Array.isArray(rawSkills)) {
      const skills = rawSkills
        .filter((r) => r && typeof r.category === 'string' && typeof r.items === 'string' && r.items.trim())
        .map((r) => ({
          category: r.category.trim().replace(/^[•\-*\s]+/, '').replace(/:+\s*$/, '').trim().slice(0, 50),
          items: r.items.trim().replace(/^[•\-*\s]+/, '').slice(0, 320),
        }))
        .filter((r) => r.category.length > 0)
        .slice(0, 14);
      if (skills.length) sections.push({ kind: 'skills', heading, skills });
    } else if ((kind === 'entries' || (!kind && Array.isArray(rawEntries))) && Array.isArray(rawEntries)) {
      const entries: ResumeEntry[] = (rawEntries as Partial<ResumeEntry>[])
        .filter((e) => e && typeof e.title === 'string' && e.title.trim())
        .map((e) => ({
          title: e.title!.trim().slice(0, 140),
          subtitle: typeof e.subtitle === 'string' && e.subtitle.trim() ? e.subtitle.trim().slice(0, 180) : undefined,
          location: typeof e.location === 'string' && e.location.trim() ? e.location.trim().slice(0, 80) : undefined,
          date: typeof e.date === 'string' && e.date.trim() ? e.date.trim().slice(0, 60) : undefined,
          links: Array.isArray(e.links)
            ? e.links
              .filter((l) => l && typeof l.label === 'string' && l.label.trim())
              .map((l) => ({
                label: l.label.trim().slice(0, 30),
                url: typeof l.url === 'string' && l.url.trim() ? l.url.trim().slice(0, 240) : undefined,
              }))
              .slice(0, 4)
            : undefined,
          bullets: Array.isArray(e.bullets)
            ? e.bullets.filter((b): b is string => typeof b === 'string' && !!b.trim()).map((b) => b.trim().replace(/^[•\-*]\s+/, '').slice(0, 450)).slice(0, 10)
            : [],
          techStack: typeof e.techStack === 'string' && e.techStack.trim() ? e.techStack.trim().slice(0, 320) : undefined,
        }))
        .slice(0, 14);
      if (entries.length) sections.push({ kind: 'entries', heading, entries });
    }
  }

  if (!sections.length) return null;
  return {
    name: candidate.name.trim().slice(0, 100),
    contacts,
    summary: typeof candidate.summary === 'string' && candidate.summary.trim() ? candidate.summary.trim().slice(0, 600) : undefined,
    sections,
  };
}

export type ResumePatchOp =
  | { type: 'bold_phrases'; phrases: string[]; sectionHeading?: string; entryTitle?: string; targetId?: string }
  | { type: 'replace_text'; find: string; replace: string }
  | { type: 'update_summary'; summary: string }
  | { type: 'update_bullet'; targetId: string; text: string }
  | { type: 'add_bullet'; targetId: string; text: string; position?: 'top' | 'bottom' }
  | { type: 'upsert_skill'; category: string; items: string; sectionHeading?: string }
  | {
    type: 'update_entry';
    targetId?: string;
    sectionHeading?: string;
    entryTitle: string;
    title?: string;
    subtitle?: string;
    date?: string;
    location?: string;
    bullets?: string[];
    techStack?: string;
  }
  | { type: 'add_entry'; sectionHeading: string; entry: ResumeEntry; position?: 'top' | 'bottom' }
  | { type: 'remove_entry'; targetId?: string; sectionHeading?: string; entryTitle: string }
  | { type: 'reorder_sections'; order: string[] }
  | { type: 'reorder_entries'; sectionHeading: string; order: string[] }
  | { type: 'remove_bullet'; targetId: string }
  | { type: 'remove_skill'; category: string; skill: string; sectionHeading?: string }
  | { type: 'remove_skill_category'; category: string; sectionHeading?: string }
  | { type: 'rename_skill_category'; category: string; newCategory: string; sectionHeading?: string }
  | { type: 'add_skill_category'; category: string; items: string; sectionHeading?: string }
  | { type: 'remove_section'; sectionHeading: string }
  | { type: 'update_contact'; label: string; value: string; url?: string }
  | { type: 'remove_contact'; label: string }
  | { type: 'update_name'; name: string }
  | { type: 'rename_section'; sectionHeading: string; newHeading: string }
  | { type: 'update_entry_link'; targetId: string; label: string; url: string };

export type ResumeIndexLine = {
  id: string;
  kind: 'section' | 'skill' | 'entry' | 'bullet' | 'techStack';
  label: string;
};

/**
 * Assigns deterministic target IDs (S0, S1.E0, S1.E0.B1) so the AI Assistant
 * edits the exact bullet/entry the user meant instead of guessing from titles.
 */
export function buildResumeIndex(resume: StructuredResume): ResumeIndexLine[] {
  const lines: ResumeIndexLine[] = [];
  if (resume.summary) {
    lines.push({ id: 'SUMMARY', kind: 'section', label: resume.summary.slice(0, 180) });
  }
  resume.sections.forEach((sec, sIdx) => {
    const sid = `S${sIdx}`;
    lines.push({ id: sid, kind: 'section', label: `${sec.heading} (${sec.kind})` });
    if (sec.kind === 'skills') {
      sec.skills.forEach((row, kIdx) => {
        lines.push({ id: `${sid}.K${kIdx}`, kind: 'skill', label: `${row.category}: ${row.items}` });
      });
    } else {
      sec.entries.forEach((entry, eIdx) => {
        const eid = `${sid}.E${eIdx}`;
        lines.push({ id: eid, kind: 'entry', label: `${entry.title}${entry.date ? ` (${entry.date})` : ''}` });
        entry.bullets.forEach((bullet, bIdx) => {
          lines.push({ id: `${eid}.B${bIdx}`, kind: 'bullet', label: bullet });
        });
        if (entry.techStack) {
          lines.push({ id: `${eid}.T`, kind: 'techStack', label: entry.techStack });
        }
      });
    }
  });
  return lines;
}

function parseEntryTarget(targetId?: string): { sIdx: number; eIdx: number; bIdx?: number; isTech?: boolean } | null {
  if (!targetId) return null;
  const m = targetId.trim().toUpperCase().match(/^S(\d+)\.E(\d+)(?:\.(B(\d+)|T))?$/);
  if (!m) return null;
  return {
    sIdx: Number(m[1]),
    eIdx: Number(m[2]),
    bIdx: m[4] !== undefined ? Number(m[4]) : undefined,
    isTech: m[3] === 'T',
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function boldPhrasesInText(text: string, phrases: string[]): { next: string; changed: boolean } {
  let changed = false;
  // Operate only on non-bold segments so we never double-wrap existing **...** spans.
  const sorted = [...new Set(phrases.map((p) => p.trim()).filter((p) => p.length >= 2))]
    .sort((a, b) => b.length - a.length);
  if (!sorted.length) return { next: text, changed: false };

  let segments = parseInlineBold(text);
  for (const phrase of sorted) {
    const regex = new RegExp(`(?<![\\w*])${escapeRegExp(phrase)}(?![\\w*])`, 'gi');
    const nextSegments: RichTextSegment[] = [];
    for (const seg of segments) {
      if (seg.bold) {
        nextSegments.push(seg);
        continue;
      }
      let lastIdx = 0;
      let match: RegExpExecArray | null;
      let segChanged = false;
      regex.lastIndex = 0;
      while ((match = regex.exec(seg.text)) !== null) {
        if (match.index > lastIdx) {
          nextSegments.push({ text: seg.text.slice(lastIdx, match.index), bold: false });
        }
        nextSegments.push({ text: match[0], bold: true });
        lastIdx = match.index + match[0].length;
        segChanged = true;
        changed = true;
      }
      if (!segChanged) {
        nextSegments.push(seg);
      } else if (lastIdx < seg.text.length) {
        nextSegments.push({ text: seg.text.slice(lastIdx), bold: false });
      }
    }
    segments = nextSegments;
  }
  const next = segments.map((s) => (s.bold ? `**${s.text}**` : s.text)).join('');
  return { next, changed };
}

function normalizeLoose(value: string): string {
  return value.toLowerCase().replace(/[-_/]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function matchesHeading(actual: string, target?: string): boolean {
  if (!target?.trim()) return true;
  const a = normalizeLoose(actual);
  const b = normalizeLoose(target);
  return a === b || a.includes(b) || b.includes(a);
}

function matchesTitle(actual: string, target?: string): boolean {
  if (!target?.trim()) return true;
  const a = normalizeLoose(actual);
  const b = normalizeLoose(target);
  return a === b || a.includes(b) || b.includes(a);
}

/**
 * Deterministically applies small surgical edits (bolding phrases, adding/updating projects,
 * fixing typos, updating skills, reordering sections) without asking an LLM to rewrite the full CV.
 */
export function applyResumePatches(
  base: StructuredResume,
  ops: ResumePatchOp[],
): { resumeData: StructuredResume; applied: number } {
  let name = base.name;
  let summary = base.summary;
  const contacts: ResumeContact[] = base.contacts.map((c) => ({ ...c }));
  const sections: ResumeSection[] = base.sections.map((sec) => (
    sec.kind === 'skills'
      ? { ...sec, skills: sec.skills.map((row) => ({ ...row })) }
      : {
        ...sec,
        entries: sec.entries.map((entry) => ({
          ...entry,
          links: entry.links ? entry.links.map((l) => ({ ...l })) : undefined,
          bullets: [...entry.bullets],
        })),
      }
  ));
  let applied = 0;

  for (const op of ops) {
    if (!op || typeof op !== 'object') continue;
    if (op.type === 'update_bullet' && typeof op.targetId === 'string' && typeof op.text === 'string') {
      const target = parseEntryTarget(op.targetId);
      const cleaned = op.text.trim().replace(/^[•\-*]\s+/, '').slice(0, 450);
      if (target && cleaned) {
        const sec = sections[target.sIdx];
        if (sec && sec.kind === 'entries') {
          const entry = sec.entries[target.eIdx];
          if (entry) {
            if (target.isTech) {
              entry.techStack = cleaned.slice(0, 320);
              applied += 1;
            } else if (target.bIdx !== undefined && target.bIdx >= 0 && target.bIdx < entry.bullets.length) {
              entry.bullets[target.bIdx] = cleaned;
              applied += 1;
            }
          }
        }
      }
    } else if (op.type === 'add_bullet' && typeof op.targetId === 'string' && typeof op.text === 'string') {
      const target = parseEntryTarget(op.targetId);
      const cleaned = op.text.trim().replace(/^[•\-*]\s+/, '').slice(0, 450);
      if (target && !target.isTech && target.bIdx === undefined && cleaned) {
        const sec = sections[target.sIdx];
        const entry = sec && sec.kind === 'entries' ? sec.entries[target.eIdx] : undefined;
        if (entry && entry.bullets.length < 10) {
          if (op.position === 'top') entry.bullets.unshift(cleaned);
          else entry.bullets.push(cleaned);
          applied += 1;
        }
      }
    } else if (op.type === 'bold_phrases' && Array.isArray(op.phrases)) {
      let opHit = false;
      const target = parseEntryTarget(op.targetId);
      if (target) {
        const sec = sections[target.sIdx];
        const entry = sec && sec.kind === 'entries' ? sec.entries[target.eIdx] : undefined;
        if (entry) {
          if (target.isTech && entry.techStack) {
            const res = boldPhrasesInText(entry.techStack, op.phrases);
            if (res.changed) { entry.techStack = res.next; opHit = true; }
          } else if (target.bIdx !== undefined && entry.bullets[target.bIdx] !== undefined) {
            const res = boldPhrasesInText(entry.bullets[target.bIdx], op.phrases);
            if (res.changed) { entry.bullets[target.bIdx] = res.next; opHit = true; }
          } else {
            entry.bullets = entry.bullets.map((bullet) => {
              const res = boldPhrasesInText(bullet, op.phrases);
              if (res.changed) opHit = true;
              return res.next;
            });
            if (entry.techStack) {
              const res = boldPhrasesInText(entry.techStack, op.phrases);
              if (res.changed) { entry.techStack = res.next; opHit = true; }
            }
          }
        }
      } else {
        const entryFilter = op.entryTitle?.trim();
        if (summary && (!op.sectionHeading || /summary/i.test(op.sectionHeading)) && !entryFilter) {
          const res = boldPhrasesInText(summary, op.phrases);
          if (res.changed) { summary = res.next; opHit = true; }
        }
        for (const sec of sections) {
          if (!matchesHeading(sec.heading, op.sectionHeading)) continue;
          if (sec.kind === 'entries') {
            for (const entry of sec.entries) {
              if (entryFilter && !matchesTitle(entry.title, entryFilter)) continue;
              entry.bullets = entry.bullets.map((bullet) => {
                const res = boldPhrasesInText(bullet, op.phrases);
                if (res.changed) opHit = true;
                return res.next;
              });
            }
          }
        }
      }
      if (opHit) applied += 1;
    } else if (op.type === 'replace_text' && typeof op.find === 'string' && op.find.length >= 1 && typeof op.replace === 'string') {
      const find = op.find;
      const replace = op.replace;
      let opHit = false;
      const swap = (val: string) => {
        if (!val.includes(find)) return val;
        opHit = true;
        return val.split(find).join(replace);
      };
      if (summary) summary = swap(summary);
      for (const sec of sections) {
        sec.heading = swap(sec.heading);
        if (sec.kind === 'skills') {
          for (const row of sec.skills) {
            row.category = swap(row.category);
            row.items = swap(row.items);
          }
        } else {
          for (const entry of sec.entries) {
            entry.title = swap(entry.title);
            if (entry.subtitle) entry.subtitle = swap(entry.subtitle);
            if (entry.location) entry.location = swap(entry.location);
            if (entry.date) entry.date = swap(entry.date);
            entry.bullets = entry.bullets.map(swap);
            if (entry.techStack) entry.techStack = swap(entry.techStack);
          }
        }
      }
      if (opHit) applied += 1;
    } else if (op.type === 'update_summary' && typeof op.summary === 'string') {
      summary = op.summary.trim().slice(0, 600) || undefined;
      applied += 1;
    } else if (op.type === 'upsert_skill' && typeof op.category === 'string' && typeof op.items === 'string') {
      const category = op.category.trim().replace(/:+\s*$/, '').slice(0, 50);
      const items = op.items.trim().slice(0, 320);
      if (!category || !items) continue;
      let skillsSec = sections.find((s): s is Extract<ResumeSection, { kind: 'skills' }> => (
        s.kind === 'skills' && matchesHeading(s.heading, op.sectionHeading)
      ));
      if (!skillsSec) {
        skillsSec = { kind: 'skills', heading: op.sectionHeading?.trim() || 'Skills', skills: [] };
        sections.unshift(skillsSec);
      }
      const existing = skillsSec.skills.find((r) => r.category.toLowerCase() === category.toLowerCase());
      if (existing) existing.items = items;
      else skillsSec.skills.push({ category, items });
      applied += 1;
    } else if (op.type === 'add_entry' && typeof op.sectionHeading === 'string' && op.entry && typeof op.entry.title === 'string') {
      const heading = op.sectionHeading.trim().slice(0, 60);
      const cleaned: ResumeEntry = {
        title: op.entry.title.trim().slice(0, 140),
        subtitle: op.entry.subtitle?.trim().slice(0, 180) || undefined,
        location: op.entry.location?.trim().slice(0, 80) || undefined,
        date: op.entry.date?.trim().slice(0, 60) || undefined,
        links: Array.isArray(op.entry.links)
          ? op.entry.links.filter((l) => l && typeof l.label === 'string' && l.label.trim()).slice(0, 4)
          : undefined,
        bullets: Array.isArray(op.entry.bullets)
          ? op.entry.bullets.filter((b): b is string => typeof b === 'string' && !!b.trim()).map((b) => b.trim().replace(/^[•\-*]\s+/, '').slice(0, 450)).slice(0, 10)
          : [],
        techStack: op.entry.techStack?.trim().slice(0, 320) || undefined,
      };
      if (!cleaned.title) continue;
      let sec = sections.find((s): s is Extract<ResumeSection, { kind: 'entries' }> => (
        s.kind === 'entries' && matchesHeading(s.heading, heading)
      ));
      if (!sec) {
        sec = { kind: 'entries', heading, entries: [] };
        sections.push(sec);
      }
      if (op.position === 'bottom') sec.entries.push(cleaned);
      else sec.entries.unshift(cleaned);
      applied += 1;
    } else if (op.type === 'update_entry' && ((typeof op.targetId === 'string' && op.targetId.trim()) || (typeof op.entryTitle === 'string' && op.entryTitle.trim()))) {
      const target = parseEntryTarget(op.targetId);
      const applyToEntry = (entry: ResumeEntry) => {
        if (typeof op.title === 'string' && op.title.trim()) entry.title = op.title.trim().slice(0, 140);
        if (typeof op.subtitle === 'string') entry.subtitle = op.subtitle.trim().slice(0, 180) || undefined;
        if (typeof op.date === 'string') entry.date = op.date.trim().slice(0, 60) || undefined;
        if (typeof op.location === 'string') entry.location = op.location.trim().slice(0, 80) || undefined;
        if (Array.isArray(op.bullets)) {
          entry.bullets = op.bullets
            .filter((b): b is string => typeof b === 'string' && !!b.trim())
            .map((b) => b.trim().replace(/^[•\-*]\s+/, '').slice(0, 450))
            .slice(0, 10);
        }
        if (typeof op.techStack === 'string') entry.techStack = op.techStack.trim().slice(0, 320) || undefined;
        applied += 1;
      };
      if (target) {
        const sec = sections[target.sIdx];
        const entry = sec && sec.kind === 'entries' ? sec.entries[target.eIdx] : undefined;
        if (entry) applyToEntry(entry);
      } else {
        const needle = op.entryTitle.trim();
        for (const sec of sections) {
          if (sec.kind !== 'entries' || !matchesHeading(sec.heading, op.sectionHeading)) continue;
          const entry = sec.entries.find((e) => matchesTitle(e.title, needle));
          if (!entry) continue;
          applyToEntry(entry);
          break;
        }
      }
    } else if (op.type === 'remove_entry' && ((typeof op.targetId === 'string' && op.targetId.trim()) || (typeof op.entryTitle === 'string' && op.entryTitle.trim()))) {
      const target = parseEntryTarget(op.targetId);
      if (target) {
        const sec = sections[target.sIdx];
        if (sec && sec.kind === 'entries' && sec.entries[target.eIdx]) {
          sec.entries.splice(target.eIdx, 1);
          applied += 1;
        }
      } else {
        const needle = op.entryTitle.trim();
        for (const sec of sections) {
          if (sec.kind !== 'entries' || !matchesHeading(sec.heading, op.sectionHeading)) continue;
          const before = sec.entries.length;
          sec.entries = sec.entries.filter((e) => !matchesTitle(e.title, needle));
          if (sec.entries.length < before) {
            applied += 1;
            break;
          }
        }
      }
    } else if (op.type === 'reorder_entries' && typeof op.sectionHeading === 'string' && Array.isArray(op.order)) {
      const sec = sections.find((s): s is Extract<ResumeSection, { kind: 'entries' }> => (
        s.kind === 'entries' && matchesHeading(s.heading, op.sectionHeading)
      ));
      if (!sec || op.order.length !== sec.entries.length) continue;
      const picked: ResumeEntry[] = [];
      const used = new Set<number>();
      let valid = true;
      for (const token of op.order) {
        const raw = String(token).trim();
        let idx = -1;
        if (/^\d+$/.test(raw)) {
          idx = Number(raw) - 1;
        } else {
          idx = sec.entries.findIndex((e, i) => !used.has(i) && matchesTitle(e.title, raw));
        }
        if (idx < 0 || idx >= sec.entries.length || used.has(idx)) {
          valid = false;
          break;
        }
        used.add(idx);
        picked.push(sec.entries[idx]);
      }
      if (valid && picked.length === sec.entries.length) {
        sec.entries = picked;
        applied += 1;
      }
    } else if (op.type === 'remove_bullet' && typeof op.targetId === 'string') {
      const target = parseEntryTarget(op.targetId);
      if (target && !target.isTech && target.bIdx !== undefined) {
        const sec = sections[target.sIdx];
        const entry = sec && sec.kind === 'entries' ? sec.entries[target.eIdx] : undefined;
        if (entry && target.bIdx >= 0 && target.bIdx < entry.bullets.length) {
          entry.bullets.splice(target.bIdx, 1);
          applied += 1;
        }
      }
    } else if (op.type === 'remove_skill' && typeof op.category === 'string' && typeof op.skill === 'string') {
      const sec = sections.find((s): s is Extract<ResumeSection, { kind: 'skills' }> => (
        s.kind === 'skills' && matchesHeading(s.heading, op.sectionHeading)
      ));
      const catLower = op.category.trim().toLowerCase();
      const row = sec?.skills.find((r) => r.category.toLowerCase() === catLower)
        ?? sec?.skills.find((r) => matchesTitle(r.category, op.category));
      const needle = op.skill.trim().toLowerCase();
      if (sec && row && needle) {
        const parts = row.items.split(',').map((s) => s.trim()).filter(Boolean);
        const nextParts = parts.filter((s) => stripInlineBold(s).toLowerCase() !== needle);
        if (nextParts.length < parts.length) {
          if (nextParts.length) row.items = nextParts.join(', ');
          else {
            sec.skills = sec.skills.filter((r) => r !== row);
            if (!sec.skills.length && sections.length > 1) {
              const sIdx = sections.indexOf(sec);
              if (sIdx >= 0) sections.splice(sIdx, 1);
            }
          }
          applied += 1;
        }
      }
    } else if (op.type === 'remove_skill_category' && typeof op.category === 'string') {
      const sec = sections.find((s): s is Extract<ResumeSection, { kind: 'skills' }> => (
        s.kind === 'skills' && matchesHeading(s.heading, op.sectionHeading)
      ));
      const row = sec?.skills.find((r) => r.category.toLowerCase() === op.category.trim().toLowerCase())
        ?? sec?.skills.find((r) => matchesTitle(r.category, op.category));
      if (sec && row && (sec.skills.length > 1 || sections.length > 1)) {
        sec.skills = sec.skills.filter((r) => r !== row);
        if (!sec.skills.length && sections.length > 1) {
          const sIdx = sections.indexOf(sec);
          if (sIdx >= 0) sections.splice(sIdx, 1);
        }
        applied += 1;
      }
    } else if (op.type === 'rename_skill_category' && typeof op.category === 'string' && typeof op.newCategory === 'string') {
      const nextCat = op.newCategory.trim().replace(/:+\s*$/, '').slice(0, 50);
      const sec = sections.find((s): s is Extract<ResumeSection, { kind: 'skills' }> => (
        s.kind === 'skills' && matchesHeading(s.heading, op.sectionHeading)
      ));
      const row = sec?.skills.find((r) => r.category.toLowerCase() === op.category.trim().toLowerCase())
        ?? sec?.skills.find((r) => matchesTitle(r.category, op.category));
      if (row && nextCat) {
        row.category = nextCat;
        applied += 1;
      }
    } else if (op.type === 'remove_section' && typeof op.sectionHeading === 'string') {
      const idx = sections.findIndex((s) => matchesHeading(s.heading, op.sectionHeading));
      if (idx >= 0 && sections.length > 1) {
        sections.splice(idx, 1);
        applied += 1;
      }
    } else if (op.type === 'remove_contact' && typeof op.label === 'string') {
      const needle = op.label.trim().toLowerCase();
      const idx = contacts.findIndex((c) => c.label.toLowerCase() === needle || normalizeLoose(c.label).includes(normalizeLoose(needle)));
      if (idx >= 0) {
        contacts.splice(idx, 1);
        applied += 1;
      }
    } else if (op.type === 'update_name' && typeof op.name === 'string') {
      const nextName = op.name.trim().slice(0, 100);
      if (nextName) {
        name = nextName;
        applied += 1;
      }
    } else if (op.type === 'add_skill_category' && typeof op.category === 'string' && typeof op.items === 'string') {
      const category = op.category.trim().replace(/:+\s*$/, '').slice(0, 50);
      const items = op.items.trim().slice(0, 320);
      if (category && items) {
        let skillsSec = sections.find((s): s is Extract<ResumeSection, { kind: 'skills' }> => (
          s.kind === 'skills' && matchesHeading(s.heading, op.sectionHeading)
        ));
        if (!skillsSec) {
          skillsSec = { kind: 'skills', heading: op.sectionHeading?.trim() || 'SKILLS', skills: [] };
          sections.unshift(skillsSec);
        }
        const existing = skillsSec.skills.find((r) => r.category.toLowerCase() === category.toLowerCase());
        if (existing) {
          const existingSet = new Set(existing.items.split(',').map((s) => s.trim().toLowerCase()));
          const additions = items.split(',').map((s) => s.trim()).filter((s) => s && !existingSet.has(s.toLowerCase()));
          if (additions.length) {
            existing.items = `${existing.items}, ${additions.join(', ')}`.slice(0, 320);
            applied += 1;
          }
        } else {
          skillsSec.skills.push({ category, items });
          applied += 1;
        }
      }
    } else if (op.type === 'update_contact' && typeof op.label === 'string' && typeof op.value === 'string') {
      const label = op.label.trim().slice(0, 40);
      const value = op.value.trim().slice(0, 140);
      const validUrl = safeUrl(op.url ?? value);
      if (label && value) {
        const existing = contacts.find((c) => c.label.toLowerCase() === label.toLowerCase());
        if (existing) {
          existing.value = value;
          if (op.url !== undefined || existing.url) existing.url = validUrl;
        } else {
          contacts.push({ label, value, ...(validUrl ? { url: validUrl } : {}) });
        }
        applied += 1;
      }
    } else if (op.type === 'rename_section' && typeof op.sectionHeading === 'string' && typeof op.newHeading === 'string') {
      const nextHeading = op.newHeading.trim().slice(0, 60);
      const sec = sections.find((s) => matchesHeading(s.heading, op.sectionHeading));
      if (sec && nextHeading) {
        sec.heading = nextHeading;
        applied += 1;
      }
    } else if (op.type === 'update_entry_link' && typeof op.targetId === 'string' && typeof op.label === 'string' && typeof op.url === 'string') {
      const target = parseEntryTarget(op.targetId);
      const label = op.label.trim().slice(0, 40);
      const validUrl = safeUrl(op.url);
      if (target && !target.isTech && target.bIdx === undefined && label && validUrl) {
        const sec = sections[target.sIdx];
        const entry = sec && sec.kind === 'entries' ? sec.entries[target.eIdx] : undefined;
        if (entry) {
          entry.links = entry.links ? [...entry.links] : [];
          const existing = entry.links.find((l) => l.label.toLowerCase() === label.toLowerCase());
          if (existing) existing.url = validUrl;
          else if (entry.links.length < 4) entry.links.push({ label, url: validUrl });
          applied += 1;
        }
      }
    } else if (op.type === 'reorder_sections' && Array.isArray(op.order)) {
      const order = op.order.map((h) => String(h).toLowerCase().trim()).filter(Boolean);
      const rank = (heading: string) => {
        const idx = order.findIndex((o) => matchesHeading(heading, o));
        return idx >= 0 ? idx : order.length + 1;
      };
      sections.sort((a, b) => rank(a.heading) - rank(b.heading));
      applied += 1;
    }
  }

  return {
    resumeData: { ...base, name, contacts, summary, sections },
    applied,
  };
}

/** Collects boldable tech-stack terms from project/entry sections so highlighting is instant and deterministic. */
export function extractTechStackPhrases(resume: StructuredResume, sectionFilter = 'project'): string[] {
  const terms = new Set<string>();
  for (const sec of resume.sections) {
    if (sec.kind !== 'entries' || !matchesHeading(sec.heading, sectionFilter)) continue;
    for (const entry of sec.entries) {
      if (entry.techStack) {
        for (const item of entry.techStack.split(/[,;|]+/)) {
          const cleaned = stripInlineBold(item).trim();
          if (cleaned.length >= 2) terms.add(cleaned);
        }
      }
      // Also highlight well-known tools/languages mentioned in project bullets.
      for (const bullet of entry.bullets) {
        const matches = stripInlineBold(bullet).match(/\b(?:React(?:\.js|JS)?|Next\.js|Node\.js|NodeJS|Express(?:\.js)?|TypeScript|JavaScript|Python|Java(?:\s+Swing)?|C\+\+|MySQL|MongoDB(?:\s+Atlas)?|PostgreSQL|Postgres|Docker|Jenkins|Terraform|Ansible|Nagios|Nginx|AWS|GCP|Vercel|Render|Razorpay|Google\s+API|OAuth(?:\s+2\.0)?|REST(?:ful)?\s+API|CI\/CD|Tailwind(?:\s+CSS)?|HTML5?|CSS3?|SQL|NoSQL|Redis|LangGraph(?:\.js)?|LangChain(?:\.js)?|Gemini|Git(?:Hub)?|\d+%|\d+\+?)\b/gi);
        if (matches) {
          for (const m of matches) {
            if (m.length >= 2) terms.add(m);
          }
        }
      }
    }
  }
  return [...terms];
}

/**
 * Deterministic offline fallback parser used only when every Gemini model is overloaded (503/timeout).
 * Preserves name, contacts, Skills rows, and entry sections from extracted PDF text plus real hyperlinks.
 */
export function normalizeResumeLineBreaks(text: string) {
  // Join soft hyphens and common word fragments, keeping compound terms hyphenated.
  return repairBrokenHyphens(text);
}

export function parseResumeTextFallback(
  plainText: string,
  pdfLinks: Array<{ label: string; url: string }> = [],
): StructuredResume | null {
  const lines = normalizeResumeLineBreaks(plainText)
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (lines.length < 3) return null;

  const headingRe = /^(SUMMARY|PROFILE|PROFESSIONAL SUMMARY|CAREER OBJECTIVE|OBJECTIVE|CORE SKILLS|TECHNICAL\s+SKILLS|SKILLS|EXPERIENCE|WORK\s+EXPERIENCE|PROFESSIONAL EXPERIENCE|EMPLOYMENT HISTORY|ACADEMIC PROJECTS|PERSONAL PROJECTS|INTERNSHIPS?|PROJECTS?|TRAINING|CERTIFICATIONS?|CERTIFICATES?|ACHIEVEMENTS?|AWARDS?|EDUCATION|PUBLICATIONS?)\s*:?$/i;
  const firstSectionIdx = lines.findIndex((line) => headingRe.test(line));
  const headerLines = firstSectionIdx > 0 ? lines.slice(0, firstSectionIdx) : lines.slice(0, 4);
  const name = headerLines[0].slice(0, 100);
  if (!name) return null;

  const findUrl = (hint: string) => pdfLinks.find((l) => l.url.toLowerCase().includes(hint) || l.label.toLowerCase().includes(hint))?.url;
  const headerJoined = headerLines.slice(1).join(' | ');
  const contacts: ResumeContact[] = [];
  const emailMatch = headerJoined.match(/[\w.+-]+@[\w.-]+\.\w+/);
  if (emailMatch) contacts.push({ label: 'Email', value: emailMatch[0], url: `mailto:${emailMatch[0]}` });
  const linkedinMatch = headerJoined.match(/linkedin\.com\/[\w\-/]+/i);
  if (linkedinMatch) contacts.push({ label: 'LinkedIn', value: linkedinMatch[0], url: findUrl('linkedin') ?? `https://${linkedinMatch[0]}` });
  const githubMatch = headerJoined.match(/github\.com\/[\w\-/]+/i);
  if (githubMatch) contacts.push({ label: 'GitHub', value: githubMatch[0], url: findUrl('github') ?? `https://${githubMatch[0]}` });
  const phoneMatch = headerJoined.match(/(?:\+?\d[\d\s\-]{8,15}\d)/);
  if (phoneMatch) contacts.push({ label: 'Mobile', value: phoneMatch[0].trim() });

  const bodyLines = firstSectionIdx >= 0 ? lines.slice(firstSectionIdx) : lines.slice(headerLines.length);
  // Identical PDF link labels refer to different projects in reading order.
  const available = pdfLinks.filter(l => !contacts.some(c => c.url === l.url));
  function takeLink(label: string) {
    const index = available.findIndex(l => l.label.trim().toLowerCase() === label.toLowerCase());
    return index < 0 ? undefined : available.splice(index, 1)[0].url;
  }
  const sections: ResumeSection[] = [];
  let summary: string | undefined;
  let currentHeading = '';
  let buffer: string[] = [];

  const dateRe = /\b((?:19|20)\d{2}(?:\s*[–\-—]\s*(?:Present|Current|(?:19|20)\d{2}))?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z']*\.?\s*\d{2,4}(?:\s*[–\-—]\s*(?:Present|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z']*\.?\s*\d{2,4}))?)$/i;

  const flushSection = () => {
    if (!currentHeading || !buffer.length) return;
    if (/^(SUMMARY|PROFILE|PROFESSIONAL SUMMARY|CAREER OBJECTIVE|OBJECTIVE)$/i.test(currentHeading)) {
      summary = buffer.join(' ').slice(0, 600);
      return;
    }
    if (/SKILLS/i.test(currentHeading)) {
      const skills: ResumeSkillRow[] = [];
      for (const line of buffer) {
        const cleaned = line.replace(/^[•\-*]\s*/, '').trim();
        const colonIdx = cleaned.indexOf(':');
        if (colonIdx > 0 && colonIdx < 45) {
          skills.push({
            category: cleaned.slice(0, colonIdx).replace(/:+\s*$/, '').trim(),
            items: cleaned.slice(colonIdx + 1).trim(),
          });
        } else if (cleaned) {
          skills.push({ category: 'Skills', items: cleaned });
        }
      }
      if (skills.length) sections.push({ kind: 'skills', heading: currentHeading, skills: skills.slice(0, 14) });
      return;
    }

    const entries: ResumeEntry[] = [];
    for (const rawLine of buffer) {
      const isBullet = /^[•\-*]\s*/.test(rawLine);
      const cleaned = rawLine.replace(/^[•\-*]\s*/, '').trim();
      if (!cleaned) continue;
      if ((isBullet || /^tech\s*stack\s*:/i.test(cleaned)) && entries.length > 0) {
        if (/^tech\s*stack\s*:/i.test(cleaned)) {
          entries[entries.length - 1].techStack = cleaned.replace(/^tech\s*stack\s*:\s*/i, '').trim();
        } else {
          entries[entries.length - 1].bullets.push(cleaned);
        }
        continue;
      }
      const dateMatch = cleaned.match(/\[Start Month\]\s*[–—-]\s*\w+\s+\d{4}$/i) ?? cleaned.match(dateRe);
      const prev = entries.at(-1);
      if (prev && !dateMatch && !cleaned.includes('|') && /projects?|training|experience/i.test(currentHeading)) {
        if (prev.techStack && (/[,;]$/.test(prev.techStack) || cleaned.includes(',') && prev.techStack.length >= 70)) {
          prev.techStack += ' ' + cleaned;
          continue;
        }
        const last = prev.bullets.at(-1);
        if (!prev.techStack && last && !/[.!?]$/.test(last) && (last.length >= 90 || /^[a-z]/.test(cleaned))) {
          prev.bullets[prev.bullets.length - 1] += ' ' + cleaned;
          continue;
        }
      }
      const date = dateMatch && dateMatch.index ? dateMatch[0].trim() : undefined;
      if (dateMatch?.index === 0 && entries.length && !entries.at(-1)!.date) {
        entries.at(-1)!.date = cleaned;
        continue;
      }
      const withoutDate = date ? cleaned.slice(0, dateMatch!.index).trim() : cleaned;
      const segments = withoutDate.split('|').map((s) => s.trim()).filter(Boolean);
      const title = segments[0] || cleaned;
      const extraLinks = segments.slice(1)
        .filter((s) => /^(github|live|demo|certificate|verify)$/i.test(s))
        .map((label) => ({ label, url: takeLink(label) }));
      const subtitleParts = segments.slice(1).filter((s) => !/^(github|live|demo|certificate|verify)$/i.test(s));
      if (prev && !extraLinks.length && /education/i.test(currentHeading) && !prev.subtitle && (!date || !prev.date)) {
        prev.subtitle = withoutDate;
        if (date) prev.date = date;
      } else {
        entries.push({
          title,
          subtitle: subtitleParts.length ? subtitleParts.join(' | ') : undefined,
          date,
          links: extraLinks.length ? extraLinks : undefined,
          bullets: [],
        });
      }
    }
    if (entries.length) sections.push({ kind: 'entries', heading: currentHeading, entries: entries.slice(0, 14) });
  };

  for (const line of bodyLines) {
    if (headingRe.test(line)) {
      flushSection();
      currentHeading = line.replace(/:$/, '').trim();
      buffer = [];
    } else {
      buffer.push(line);
    }
  }
  flushSection();

  if (!sections.length) return null;
  return { name, contacts, summary, sections };
}

function unescapeLatexText(raw: string): string {
  // Convert \textbf{...} into **...** before unescaping so inline bold round-trips across Preview/PDF/DOCX.
  let out = raw;
  out = out.replace(/\\(?:href|lnk)\{([^}]*)\}\{((?:[^{}]|\{[^{}]*\})*)\}/g, '$2');
  out = out.replace(/\\textcolor\{[^}]*\}\{((?:[^{}]|\{[^{}]*\})*)\}/g, '$1');
  out = out.replace(/\\textit\{((?:[^{}]|\{[^{}]*\})*)\}/g, '$1');
  out = out.replace(/\\textbf\{((?:[^{}]|\{[^{}]*\})*)\}/g, '**$1**');
  out = out.replace(/\\MakeUppercase\{((?:[^{}]|\{[^{}]*\})*)\}/g, '$1');
  out = out
    .replace(/\$\\rightarrow\$/g, '→')
    .replace(/\\textbackslash\{\}/g, '\\')
    .replace(/\\textasciitilde\{\}/g, '~')
    .replace(/\\textasciicircum\{\}/g, '^')
    .replace(/\\textbar\\?/g, '|')
    .replace(/\\enspace/g, ' ')
    .replace(/\\&/g, '&')
    .replace(/\\%/g, '%')
    .replace(/\\\$/g, '$')
    .replace(/\\#/g, '#')
    .replace(/\\_/g, '_')
    .replace(/\\\{/g, '{')
    .replace(/\\\}/g, '}')
    .replace(/--/g, '–')
    .replace(/\\(?:par|noindent|vspace\{[^}]*\}|hspace\{[^}]*\})/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return out;
}

function parseLinkChunk(chunk: string): ResumeLink | null {
  const hrefMatch = chunk.match(/\\(?:href|lnk)\{([^}]*)\}\{((?:[^{}]|\{[^{}]*\})*)\}/);
  if (hrefMatch) {
    const label = unescapeLatexText(hrefMatch[2]);
    const url = hrefMatch[1].replace(/\\([%#])/g, '$1').trim();
    return label ? { label, url: url || undefined } : null;
  }
  const colorMatch = chunk.match(/\\textcolor\{[^}]*\}\{((?:[^{}]|\{[^{}]*\})*)\}/);
  if (colorMatch) {
    const label = unescapeLatexText(colorMatch[1]);
    return label ? { label } : null;
  }
  const plain = unescapeLatexText(chunk);
  return plain ? { label: plain } : null;
}

/**
 * Parses LaTeX generated by renderResumeLatex() (and user edits to it) back into
 * StructuredResume + ResumeStyle so Live .tex edits update Visual Preview, PDF, and DOCX immediately.
 */
export function parseRenderedLatex(
  latex: string,
  baseStyle?: Partial<ResumeStyle>,
): { resumeData: StructuredResume | null; style: Partial<ResumeStyle>; exact: boolean } {
  const stylePatch: Partial<ResumeStyle> = {};
  const accentMatch = latex.match(/\\definecolor\{accent\}\{HTML\}\{([0-9a-fA-F]{6})\}/);
  if (accentMatch) stylePatch.accentColor = normalizeHexColor(accentMatch[1]);
  const linkMatch = latex.match(/\\definecolor\{linkcolor\}\{HTML\}\{([0-9a-fA-F]{6})\}/);
  if (linkMatch) stylePatch.linkColor = normalizeHexColor(linkMatch[1]);
  if (/\\usepackage(?:\[[^\]]*\])?\{helvet\}|\\sfdefault/.test(latex)) stylePatch.fontFamily = 'sans';
  else if (/\\usepackage\{lmodern\}/.test(latex)) stylePatch.fontFamily = 'serif';
  const docClassMatch = latex.match(/\\documentclass\[([^\]]+)\]/);
  if (docClassMatch) {
    const opts = docClassMatch[1];
    if (/letterpaper/.test(opts)) stylePatch.pageSize = 'letter';
    else if (/a4paper/.test(opts)) stylePatch.pageSize = 'a4';
    if (/11pt/.test(opts)) stylePatch.fontSize = '11pt';
    else if (/10pt/.test(opts)) stylePatch.fontSize = '10pt';
  }
  const bodyStart = latex.indexOf('\\begin{document}');
  const bodyEnd = latex.lastIndexOf('\\end{document}');
  const body = bodyStart >= 0
    ? latex.slice(bodyStart + '\\begin{document}'.length, bodyEnd > bodyStart ? bodyEnd : undefined)
    : latex;
  if (/\\small\b/.test(body.slice(0, 120))) stylePatch.fontSize = '9pt';

  if (!body.includes('\\cvsection{')) {
    return { resumeData: null, style: stylePatch, exact: false };
  }

  const firstSectionIdx = body.indexOf('\\cvsection{');
  const headerBlock = body.slice(0, firstSectionIdx);
  if (/\\begin\{center\}/.test(headerBlock)) stylePatch.headerAlign = 'center';
  else stylePatch.headerAlign = 'left';

  const nameMatch = headerBlock.match(/\\fontsize\{[^}]+\}\{[^}]+\}\\selectfont\s+([^}]+)\}/);
  const name = nameMatch ? unescapeLatexText(nameMatch[1]) : 'Resume';

  const contacts: ResumeContact[] = [];
  const contactHrefRe = /([^:\n\\&|]+?):\s*\\href\{([^}]*)\}\{((?:[^{}]|\{[^{}]*\})*)\}/g;
  let cm: RegExpExecArray | null;
  while ((cm = contactHrefRe.exec(headerBlock)) !== null) {
    const label = unescapeLatexText(cm[1]);
    const url = cm[2].replace(/\\([%#])/g, '$1').trim();
    const value = unescapeLatexText(cm[3]);
    if (label && value) contacts.push({ label, value, url: url || undefined });
  }
  const contactColorRe = /([^:\n\\&|]+?):\s*\\textcolor\{linkcolor\}\{((?:[^{}]|\{[^{}]*\})*)\}/g;
  while ((cm = contactColorRe.exec(headerBlock)) !== null) {
    const label = unescapeLatexText(cm[1]);
    const value = unescapeLatexText(cm[2]);
    if (label && value && !contacts.some((c) => c.label.toLowerCase() === label.toLowerCase())) {
      contacts.push({ label, value });
    }
  }

  const sectionParts = body.slice(firstSectionIdx).split(/\\cvsection\{/);
  let summary: string | undefined;
  const sections: ResumeSection[] = [];

  for (const part of sectionParts) {
    if (!part.trim()) continue;
    const closeIdx = part.indexOf('}');
    if (closeIdx < 0) continue;
    const heading = unescapeLatexText(part.slice(0, closeIdx));
    const content = part.slice(closeIdx + 1);
    if (!heading) continue;

    if (/^(summary|profile|objective)$/i.test(heading)) {
      const text = unescapeLatexText(content);
      if (text) summary = text.slice(0, 600);
      continue;
    }

    if (content.includes('\\begin{tabular}')) {
      const skills: ResumeSkillRow[] = [];
      const rowRe = /\\textbullet\\?\s*\\textcolor\{accent\}\{\\textbf\{([^}]+?):?\}\}\s*&\s*([\s\S]*?)\\\\/g;
      let rm: RegExpExecArray | null;
      while ((rm = rowRe.exec(content)) !== null) {
        const category = unescapeLatexText(rm[1]).replace(/:+\s*$/, '').trim();
        const items = unescapeLatexText(rm[2]);
        if (category && items) skills.push({ category, items });
      }
      if (skills.length) {
        sections.push({ kind: 'skills', heading, skills });
        continue;
      }
    }

    const entries: ResumeEntry[] = [];
    const blocks = content.split(/(?=\\noindent\b)/);
    for (const rawBlock of blocks) {
      if (!rawBlock.trim().startsWith('\\noindent')) continue;
      const lines = rawBlock.replace(/\\vspace\{[^}]*\}/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
      const topLine = lines[0] ?? '';
      const hfillIdx = topLine.indexOf('\\hfill');
      const leftTop = (hfillIdx >= 0 ? topLine.slice(0, hfillIdx) : topLine).replace(/^\\noindent\s*/, '').trim();
      const rightTop = hfillIdx >= 0 ? unescapeLatexText(topLine.slice(hfillIdx + '\\hfill'.length)) : '';

      const titleMatch = leftTop.match(/\\textcolor\{accent\}\{\\textbf\{((?:[^{}]|\{[^{}]*\})*)\}\}/);
      const title = titleMatch ? unescapeLatexText(titleMatch[1]) : unescapeLatexText(leftTop);
      if (!title) continue;

      const afterTitle = titleMatch ? leftTop.slice((titleMatch.index ?? 0) + titleMatch[0].length) : '';
      let inlineSubtitle: string | undefined;
      let linksSource = afterTitle;
      const dashIdx = afterTitle.indexOf(' -- ');
      if (dashIdx >= 0) {
        linksSource = afterTitle.slice(0, dashIdx);
        inlineSubtitle = unescapeLatexText(afterTitle.slice(dashIdx + 4)) || undefined;
      }
      const links = linksSource
        .split(/\\textbar\\?/)
        .map((chunk) => parseLinkChunk(chunk.trim()))
        .filter((item): item is ResumeLink => Boolean(item));

      let subtitle = inlineSubtitle;
      let date: string | undefined;
      let location: string | undefined;
      const isEducation = /education|academic/i.test(heading);

      if (isEducation) {
        location = rightTop || undefined;
      } else {
        date = rightTop || undefined;
      }

      const subLine = lines.find((l, i) => i > 0 && !l.startsWith('\\begin{itemize}') && !l.startsWith('\\item') && !l.startsWith('\\end{itemize}'));
      if (subLine) {
        if (subLine.includes('\\hfill')) {
          const sh = subLine.indexOf('\\hfill');
          subtitle = unescapeLatexText(subLine.slice(0, sh)) || subtitle;
          date = unescapeLatexText(subLine.slice(sh + '\\hfill'.length)) || date;
        } else {
          subtitle = unescapeLatexText(subLine) || subtitle;
        }
      }

      const bullets: string[] = [];
      let techStack: string | undefined;
      const itemizeMatch = rawBlock.match(/\\begin\{itemize\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{itemize\}/);
      if (itemizeMatch) {
        const items = itemizeMatch[1].split(/\\item\s+/).slice(1);
        for (const rawItem of items) {
          const cleaned = unescapeLatexText(rawItem);
          if (!cleaned) continue;
          if (/^\*\*Tech Stack:\*\*/i.test(cleaned) || /^Tech Stack:/i.test(cleaned)) {
            techStack = stripTechStackPrefix(cleaned);
          } else {
            bullets.push(cleaned);
          }
        }
      }

      entries.push({
        title,
        subtitle,
        location,
        date,
        links: links.length ? links : undefined,
        bullets,
        techStack,
      });
    }

    if (entries.length) sections.push({ kind: 'entries', heading, entries });
  }

  if (!sections.length) {
    return { resumeData: null, style: stylePatch, exact: false };
  }
  return {
    resumeData: {
      name,
      contacts,
      summary,
      sections,
    },
    style: { ...(baseStyle ?? {}), ...stylePatch },
    exact: true,
  };
}
