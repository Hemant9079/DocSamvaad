export type ResumeFontFamily = 'serif' | 'sans';
export type ResumeHeaderAlign = 'left' | 'center';
export type ResumeSpacing = 'compact' | 'normal';
export type ResumeSize = '9pt' | '10pt' | '11pt';

export type ResumeStyle = {
  accentColor: string; // #RRGGBB
  fontFamily: ResumeFontFamily;
  fontSize: ResumeSize;
  headerAlign: ResumeHeaderAlign;
  spacing: ResumeSpacing;
};

export const DEFAULT_RESUME_STYLE: ResumeStyle = {
  accentColor: '#353B7A',
  fontFamily: 'serif',
  fontSize: '10pt',
  headerAlign: 'left',
  spacing: 'compact',
};

export const ACCENT_PRESETS = [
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

export function normalizeHexColor(value: unknown, fallback = '#353B7A'): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return '#' + trimmed.toUpperCase();
  return fallback;
}

export function normalizeResumeStyle(input?: Partial<ResumeStyle> | null): ResumeStyle {
  return {
    accentColor: normalizeHexColor(input?.accentColor, DEFAULT_RESUME_STYLE.accentColor),
    fontFamily: input?.fontFamily === 'sans' ? 'sans' : 'serif',
    fontSize: input?.fontSize === '9pt' || input?.fontSize === '11pt' ? input.fontSize : '10pt',
    headerAlign: input?.headerAlign === 'center' ? 'center' : 'left',
    spacing: input?.spacing === 'normal' ? 'normal' : 'compact',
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
  return `\\textcolor{accent}{${escapeLatex(label)}}`;
}

export function numericFontSize(size: ResumeSize): number {
  return size === '9pt' ? 9 : size === '11pt' ? 11 : 10;
}

/**
 * Normalizes entries defensively so Education stays 2 crisp lines (never 3 with CGPA bullet)
 * and inline link words like "Certificate" never drop onto an italic second line.
 */
export function normalizeEntryLayout(entry: ResumeEntry, sectionHeading: string): ResumeEntry {
  const isEducation = /education|academic/i.test(sectionHeading) || Boolean(entry.location && entry.subtitle);
  const isCertOrAchievement = /certif|achieve|award|honor/i.test(sectionHeading);

  let subtitle = entry.subtitle?.trim() || undefined;
  let links = entry.links ? [...entry.links] : [];
  let bullets = [...entry.bullets];

  // If Gemini put "Certificate" / "Live" / "GitHub" into subtitle, promote it to inline links.
  if (subtitle && /^(certificate|credential|verify|github|live|demo)(\s*\|\s*(certificate|credential|verify|github|live|demo))*$/i.test(subtitle)) {
    for (const label of subtitle.split('|').map((s) => s.trim()).filter(Boolean)) {
      if (!links.some((l) => l.label.toLowerCase() === label.toLowerCase())) {
        links.push({ label });
      }
    }
    subtitle = undefined;
  }

  // Collapse Education bullets (e.g. "Computer Science and Engineering; CGPA: 7.10") onto line 2.
  if (isEducation && bullets.length > 0) {
    const joined = bullets.join('; ').trim();
    subtitle = subtitle ? `${subtitle} - ${joined}` : joined;
    bullets = [];
  }

  // Keep Certificates single-line if bullets just repeat the title or are filler.
  if (isCertOrAchievement && bullets.length === 1 && bullets[0].length < 110 && !entry.techStack) {
    // Keep genuine achievement metrics/details only when not a certificate section.
    if (/certif/i.test(sectionHeading)) bullets = [];
  }

  return {
    ...entry,
    subtitle,
    links: links.length ? links : undefined,
    bullets,
  };
}

/**
 * Deterministically renders structured resume data into exact, 1-page, compile-safe LaTeX:
 * uniform accent-colored \hrule section lines, tight non-tabularx entry rows,
 * aligned skills table, regular-weight right-aligned dates, and colorlinks=true.
 */
export function renderResumeLatex(data: StructuredResume, rawStyle?: Partial<ResumeStyle>): string {
  const style = normalizeResumeStyle(rawStyle);
  const accentHex = style.accentColor.slice(1);
  const compact = style.spacing === 'compact';
  const docSize = style.fontSize === '9pt' ? '10pt' : style.fontSize;
  const marginX = compact ? '0.46in' : '0.58in';
  const marginTop = compact ? '0.38in' : '0.5in';
  const marginBottom = compact ? '0.34in' : '0.46in';
  const sectionTopSpace = compact ? '6pt' : '10pt';
  const sectionBottomSpace = compact ? '3pt' : '5pt';
  const itemSep = compact ? '0.5pt' : '2pt';
  const entryGap = compact ? '3pt' : '6pt';
  const bodySizeCmd = style.fontSize === '9pt' ? '\\small' : '';
  const fontPackages = style.fontFamily === 'sans'
    ? '\\usepackage[scaled=0.92]{helvet}\n\\renewcommand{\\familydefault}{\\sfdefault}'
    : '\\usepackage{lmodern}';

  const lines: string[] = [
    `\\documentclass[${docSize},letterpaper]{article}`,
    '\\usepackage[T1]{fontenc}',
    '\\usepackage[utf8]{inputenc}',
    fontPackages,
    `\\usepackage[left=${marginX},right=${marginX},top=${marginTop},bottom=${marginBottom}]{geometry}`,
    '\\usepackage{xcolor}',
    '\\usepackage{enumitem}',
    '\\usepackage{tabularx}',
    `\\definecolor{accent}{HTML}{${accentHex}}`,
    '\\definecolor{bodytext}{HTML}{1E1E24}',
    '\\usepackage[colorlinks=true,urlcolor=accent,linkcolor=accent]{hyperref}',
    '\\pagestyle{empty}',
    '\\setlength{\\parindent}{0pt}',
    '\\setlength{\\parskip}{0pt}',
    '\\setlength{\\tabcolsep}{0pt}',
    '\\newcommand{\\cvsection}[1]{%',
    `  \\par\\vspace{${sectionTopSpace}}%`,
    '  {\\color{accent}\\textbf{\\MakeUppercase{#1}}}\\par\\vspace{1.5pt}%',
    '  {\\color{accent}\\hrule height 0.65pt}\\vspace{' + sectionBottomSpace + '}%',
    '}',
    '\\begin{document}',
    '\\color{bodytext}',
    ...(bodySizeCmd ? [bodySizeCmd] : []),
  ];

  // Header
  if (style.headerAlign === 'center') {
    lines.push('\\begin{center}');
    lines.push(`{\\color{accent}\\fontsize{25}{29}\\selectfont ${escapeLatex(data.name)}}`);
    if (data.contacts.length) {
      const contactLine = data.contacts
        .map((c) => `${escapeLatex(c.label)}: ${renderLatexLink(c.value, c.url ?? c.value)}`)
        .join(' \\enspace|\\enspace ');
      lines.push(`\\\\[4pt]{\\small ${contactLine}}`);
    }
    lines.push('\\end{center}');
    lines.push(`\\vspace{${compact ? '-4pt' : '0pt'}}`);
  } else {
    lines.push(`{\\color{accent}\\fontsize{25}{29}\\selectfont ${escapeLatex(data.name)}}\\par\\vspace{4pt}`);
    if (data.contacts.length) {
      const leftContacts: ResumeContact[] = [];
      const rightContacts: ResumeContact[] = [];
      data.contacts.forEach((contact, idx) => {
        if (idx % 2 === 0) leftContacts.push(contact);
        else rightContacts.push(contact);
      });
      const rows = Math.max(leftContacts.length, rightContacts.length);
      lines.push('{\\small\\renewcommand{\\arraystretch}{1.08}%');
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
    lines.push(`{\\small ${escapeLatex(data.summary.trim())}}\\par`);
  }

  for (const section of data.sections) {
    lines.push(`\\cvsection{${escapeLatex(section.heading)}}`);
    if (section.kind === 'skills') {
      lines.push('{\\small\\renewcommand{\\arraystretch}{1.12}%');
      lines.push('\\begin{tabular}{@{}p{0.255\\textwidth} p{0.735\\textwidth}@{}}');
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
        lines.push(`\\noindent\\textcolor{accent}{${escapeLatex(entry.title)}}${linkSuffix}\\hfill ${escapeLatex(entry.location ?? '')}\\par`);
        if (entry.subtitle || entry.date) {
          lines.push(`{\\small ${escapeLatex(entry.subtitle ?? '')}\\hfill ${escapeLatex(entry.date ?? '')}}\\par`);
        }
      } else {
        const titlePart = `\\textcolor{accent}{${escapeLatex(entry.title)}}${linkSuffix}`;
        const datePart = entry.date ? escapeLatex(entry.date) : '';
        if (entry.subtitle && !entry.bullets.length && !entry.techStack) {
          lines.push(`\\noindent ${titlePart} -- ${escapeLatex(entry.subtitle)}\\hfill ${datePart}\\par`);
        } else {
          lines.push(`\\noindent ${titlePart}\\hfill ${datePart}\\par`);
          if (entry.subtitle) {
            lines.push(`{\\small\\textit{${escapeLatex(entry.subtitle)}}}\\par`);
          }
        }
      }

      if (entry.bullets.length || entry.techStack?.trim()) {
        lines.push(`\\begin{itemize}[leftmargin=1.35em,itemsep=${itemSep},topsep=1.5pt,parsep=0pt,partopsep=0pt]`);
        for (const bullet of entry.bullets) {
          lines.push(`  \\item {\\small ${escapeLatex(bullet)}}`);
        }
        if (entry.techStack?.trim()) {
          lines.push(`  \\item {\\small \\textbf{Tech Stack:} ${escapeLatex(entry.techStack.trim())}}`);
        }
        lines.push('\\end{itemize}');
      }

      if (idx < normalizedEntries.length - 1) {
        const hasBody = entry.bullets.length > 0 || Boolean(entry.techStack?.trim()) || isEducationEntry;
        lines.push(`\\vspace{${hasBody ? entryGap : compact ? '1.5pt' : '3pt'}}`);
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
          category: r.category.trim().slice(0, 50),
          items: r.items.trim().slice(0, 320),
        }))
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
            ? e.bullets.filter((b): b is string => typeof b === 'string' && !!b.trim()).map((b) => b.trim().slice(0, 450)).slice(0, 10)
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
