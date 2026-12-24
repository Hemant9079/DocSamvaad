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

export function normalizeEntryLayout(entry: ResumeEntry, sectionHeading: string): ResumeEntry {
  const isEducation = /education|academic/i.test(sectionHeading) || Boolean(entry.location && entry.subtitle);
  const isCert = /certif/i.test(sectionHeading);

  let subtitle = entry.subtitle?.trim() || undefined;
  const links = entry.links ? [...entry.links] : [];
  let bullets = [...entry.bullets];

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

  if (isCert && bullets.length === 1 && bullets[0].length < 110 && !entry.techStack) {
    bullets = [];
  }

  return {
    ...entry,
    subtitle,
    links: links.length ? links : undefined,
    bullets,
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
    lines.push(`${escapeLatex(data.summary.trim())}\\par`);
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
          lines.push(`  \\item ${escapeLatex(bullet)}`);
        }
        if (entry.techStack?.trim()) {
          lines.push(`  \\item \\textbf{Tech Stack:} ${escapeLatex(entry.techStack.trim())}`);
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
  if (data.summary) parts.push(data.summary);
  for (const section of data.sections) {
    parts.push(section.heading);
    if (section.kind === 'skills') {
      for (const row of section.skills) parts.push(`${row.category}: ${row.items}`);
    } else {
      for (const entry of section.entries) {
        parts.push([entry.title, entry.subtitle, entry.location, entry.date].filter(Boolean).join(' - '));
        for (const bullet of entry.bullets) parts.push(bullet);
        if (entry.techStack) parts.push('Tech Stack: ' + entry.techStack);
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

function pickSkillRowIndex(skills: ResumeSkillRow[], keyword: string): number {
  const kw = keyword.toLowerCase();
  const findBy = (re: RegExp) => skills.findIndex((row) => re.test(row.category));
  if (/\b(docker|kubernetes|k8s|jenkins|terraform|ansible|nagios|nginx|ci|cd|aws|gcp|azure|cloud|devops|linux|vercel|render|git)\b/.test(kw)) {
    const idx = findBy(/devops|cloud|tool|platform|infra/i);
    if (idx >= 0) return idx;
  }
  if (/\b(python|java|javascript|typescript|c\+\+|c#|go|golang|rust|sql|ruby|php|kotlin|swift)\b/.test(kw)) {
    const idx = findBy(/language/i);
    if (idx >= 0) return idx;
  }
  if (/\b(react|next|vue|angular|node|express|spring|django|flask|tailwind|bootstrap|graphql|rest|front|back|web|html|css|redux)\b/.test(kw)) {
    const idx = findBy(/framework|librar|web|markup|stack/i);
    if (idx >= 0) return idx;
  }
  if (/\b(postgres|mysql|mongo|redis|database|nosql|prisma|supabase|firebase)\b/.test(kw)) {
    const idx = findBy(/database|data|tool|platform/i);
    if (idx >= 0) return idx;
  }
  const fallback = findBy(/core|fundamental|technical|additional|other|skill/i);
  return fallback >= 0 ? fallback : Math.max(0, skills.length - 1);
}

/**
 * Guarantees every student-selected keyword actually appears in the regenerated resume,
 * inserting any keyword Gemini omitted into the best-matching Skills row.
 */
export function ensureSelectedKeywordsIncluded(
  data: StructuredResume,
  selectedKeywords: string[],
): { resumeData: StructuredResume; addedKeywords: string[]; autoInserted: string[] } {
  const cleaned = [...new Set(selectedKeywords.map((k) => k.trim()).filter(Boolean))];
  if (!cleaned.length) return { resumeData: data, addedKeywords: [], autoInserted: [] };

  const currentText = structuredResumeToPlainText(data);
  const sections: ResumeSection[] = data.sections.map((section) => (
    section.kind === 'skills'
      ? { ...section, skills: section.skills.map((row) => ({ ...row })) }
      : { ...section, entries: section.entries.map((entry) => ({ ...entry, bullets: [...entry.bullets] })) }
  ));

  const autoInserted: string[] = [];
  const missingNow = cleaned.filter((kw) => !keywordPresentInText(currentText, kw));

  if (missingNow.length > 0) {
    let skillsSection = sections.find((s): s is Extract<ResumeSection, { kind: 'skills' }> => s.kind === 'skills');
    if (!skillsSection) {
      skillsSection = { kind: 'skills', heading: 'Skills', skills: [{ category: 'Technical Skills', items: '' }] };
      sections.unshift(skillsSection);
    }
    if (!skillsSection.skills.length) {
      skillsSection.skills.push({ category: 'Additional Skills', items: '' });
    }

    for (const rawKw of missingNow) {
      const label = formatKeywordLabel(rawKw);
      const rowIdx = pickSkillRowIndex(skillsSection.skills, rawKw);
      const row = skillsSection.skills[rowIdx];
      row.items = row.items.trim() ? `${row.items.trim().replace(/,\s*$/, '')}, ${label}` : label;
      autoInserted.push(label);
    }
  }

  return {
    resumeData: { ...data, sections },
    addedKeywords: cleaned.map(formatKeywordLabel),
    autoInserted,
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
