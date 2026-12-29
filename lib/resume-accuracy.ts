import { applyResumePatches, normalizeResumeLineBreaks, structuredResumeToPlainText } from './resume-document.ts';
import type { ResumePatchOp, StructuredResume } from './resume-document';


// In preserve mode even a syntactically valid rewrite can silently change layout.
export function lockedBody(before: string, after: string, request: string, skills: string[] = []) {
  const lines = before.split('\n'), edited = after.split('\n');
  if (lines.length !== edited.length || before === after) return false;
  let section = '', changed = 0;
  const syntax = (s: string) => JSON.stringify(s.match(/^\s+|\\(?:[a-zA-Z]+|.)|[{}&$#_^~]|%.*$|\[[^\]]*\]/g));
  const remaining = new Set(skills);
  for (const [i, line] of lines.entries()) {
    const heading = line.match(/\\(?:sub)*section\*?\{([^}]+)\}/);
    if (heading) section = heading[1];
    const next = edited[i];
    if (next === line) continue;
    if (heading || syntax(line) !== syntax(next) || /\\(?:href|url|begin|end|vspace|hspace|setlength|includegraphics)\b/.test(line)) return false;
    changed++;
    if (skills.length) {
      if (!/\bskills\b/i.test(section)) return false;
      let restored = next;
      for (const skill of remaining) {
        if (!skill || line.includes(skill)) continue;
        for (const piece of [', ' + skill, skill + ', ', '; ' + skill]) {
          if (!restored.includes(piece)) continue;
          restored = restored.replace(piece, '');
          remaining.delete(skill);
          break;
        }
      }
      if (restored !== line) return false;
    } else {
      if (!section || !contains(request, section) || !/\b(rewrite|improve|correct|polish|shorten|fix)\b/i.test(request)) return false;
      if (!safeRewrite(line, next)) return false;
    }
  }
  return skills.length ? remaining.size === 0 : changed === 1;
}

function tokens(text: string): string[] {
  return text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+(?:[.@][\p{L}\p{N}]+)*(?:\+\+|#|%)?/gu) ?? [];
}

function contains(source: string, phrase: string) {
  const key = tokens(phrase).join(' ');
  return !!key && (' ' + tokens(source).join(' ') + ' ').includes(' ' + key + ' ');
}

// Restore transcription drift only when both parsers agree on the entry and bullet order.
export function restoreSourceBullets(data: StructuredResume, original: StructuredResume) {
  const result = structuredClone(data);
  for (const section of result.sections) {
    if (section.kind !== 'entries') continue;
    const matching = original.sections.filter(s => s.heading.toLowerCase() === section.heading.toLowerCase());
    const source = matching[0];
    if (matching.length !== 1 || source.kind !== 'entries') continue;
    for (const entry of section.entries) {
      const matches = source.entries.filter(e => e.title === entry.title && e.date === entry.date);
      if (matches.length !== 1 || matches[0].bullets.length !== entry.bullets.length) continue;
      const bullets = matches[0].bullets;
      const aligned = bullets.every((line, i) => {
        if (line === entry.bullets[i]) return true;
        const words = tokens(line);
        const proposed = tokens(entry.bullets[i]);
        return words.length >= 6 && proposed.length === words.length &&
          words.filter((word, j) => word === proposed[j]).length >= words.length * 0.8;
      });
      if (aligned) entry.bullets = [...bullets];
    }
  }
  return result;
}

// Check the transcription against the original text, never the job description.
export function groundedExtraction(data: StructuredResume, source: string, links: { url: string }[] = []) {
  if (!source.trim()) return false;
  const words = tokens(normalizeResumeLineBreaks(source));
  const searchable = ' ' + words.join(' ') + ' ';
  const inSource = (value: string) => searchable.includes(' ' + tokens(value).join(' ') + ' ');
  const visible = structuredResumeToPlainText(data);
  const extracted = new Set(tokens(visible));
  const fields = [data.name, data.summary];
  const urls = data.contacts.map(c => c.url);
  for (const c of data.contacts) {
    if (!inSource(c.value) && !links.some(l => l.url.includes(c.value))) return false;
  }
  for (const section of data.sections) {
    if (!inSource(section.heading)) return false;
    if (section.kind === 'skills') {
      for (const row of section.skills) {
        if (row.category !== 'Skills' && !inSource(row.category)) return false;
        fields.push(...row.items.split(/[,;|]/).filter(s => s.trim()));
      }
    } else for (const e of section.entries) {
      fields.push(e.title, e.subtitle, e.location, e.date, e.techStack, ...e.bullets);
      for (const link of e.links ?? []) urls.push(link.url);
    }
  }
  for (const url of urls) {
    if (!url || links.some(l => l.url === url)) continue;
    const raw = url.replace(/^(https?:\/\/|mailto:|tel:)/i, '');
    if (!raw || !source.split(/[\s|<>]+/).some(s => s === url || s === raw)) return false;
  }
  // Reject fabricated claims assembled from unrelated words and large omissions.
  if (!fields.every(f => !f || inSource(f))) return false;
  if (words.some(t => /\d/.test(t) && !extracted.has(t) && !urls.some(u => u && tokens(u).includes(t)))) return false;
  return words.filter(w => extracted.has(w)).length >= words.length * .85;
}

export function exactChange(request: string) {
  const cleaned = request.trim().replace(/^[“”"]+|[“”"]+$/g, (m) => (m.length === 1 && request.trim().endsWith(m) ? m : '')).trim();
  // Leave style/layout and reorder commands to their dedicated fast-paths / ops.
  if (/\b(?:accent|colou?r|theme|font|spacing|alignment|align|page\s*size|order|reorder|re-order|swap)\b/i.test(cleaned)) return;
  const input = cleaned.replace(/\s+in (?:my |the )?(skills|experience|education|projects|summary)(?: section)?[.!]?$/i, '');
  const suffix = cleaned.slice(input.length).match(/(skills|experience|education|projects|summary)/i)?.[1];
  const match = input.match(/^(?:please\s+|pls\s+)?(?:replace|change|chng|correct|update|updat)\s+(?:(?:my\s+)?(graduation year|education|summary|projects?|experience|skills?|name|email|phone|location|date)\s+from\s+)?(?:"([^"]+)"|“([^”]+)”|(.+?))\s+(?:with|to|into|like|as)\s+(?:"([^"]+)"|“([^”]+)”|(.+?))\.?$/i);
  if (!match) return;
  const find = match[2] ?? match[3] ?? match[4];
  const replacement = match[5] ?? match[6] ?? match[7];
  if (!find.trim() || !replacement.trim() || /[\r\n]|\*\*/.test(find + replacement) ||
      (match[7] && /\b(?:and|then|also|but|only|except|without|in my)\b/i.test(replacement))) return;
  return { scope: (match[1] ?? suffix)?.toLowerCase(), find, replacement };
}

// Apply an explicit correction to one unique field. Preserve everything else by construction.
export function correctField(base: StructuredResume, change: NonNullable<ReturnType<typeof exactChange>>) {
  const { scope, find, replacement } = change;
  if (scope === 'graduation year' && ![find,replacement].every(v => /^(19|20)\d\d$/.test(v))) return;
  const next = structuredClone(base);
  let count = 0;
  const swap = (s: string) => {
    return s.replaceAll(find, (_, offset: number) => {
      const left = s[offset - 1] ?? '', right = s[offset + find.length] ?? '';
      const word = /[\p{L}\p{N}+#]/u;
      if ((word.test(left) && word.test(find[0])) || (word.test(right) && word.test(find.at(-1)!))) return find;
      count++;
      return replacement;
    });
  };
  if (scope === 'name' || !scope) next.name = swap(next.name);
  if (next.summary && (!scope || scope === 'summary')) next.summary = swap(next.summary);
  for (const c of next.contacts) {
    if (scope && !(scope === 'phone' ? /mobile|phone/i.test(c.label) : c.label.toLowerCase() === scope)) continue;
    const old = c.value;
    c.value = swap(old);
    if (old !== c.value && c.url && ['mailto:' + old, 'tel:' + old].includes(c.url)) c.url = c.url.replace(old, () => c.value);
  }
  for (const s of next.sections) {
    if (scope && !['date','location'].includes(scope) &&
        !s.heading.toLowerCase().includes(scope === 'graduation year' ? 'education' : scope.replace(/s$/, ''))) continue;
    if (s.kind === 'skills') {
      if (scope !== 'date' && scope !== 'location') for (const row of s.skills) row.items = swap(row.items);
    } else for (const e of s.entries) {
      if (e.date && scope !== 'location') e.date = swap(e.date);
      if (scope === 'graduation year' || scope === 'date') continue;
      if (e.location) e.location = swap(e.location);
      if (scope === 'location') continue;
      e.title = swap(e.title);
      if (e.subtitle) e.subtitle = swap(e.subtitle);
      if (e.techStack) e.techStack = swap(e.techStack);
      e.bullets = e.bullets.map(swap);
    }
  }
  return count === 1 ? next : undefined;
}

const wording = new Set(tokens('a an the and for to in of by on using with from as at into through via was were is are have has had built developed created implemented made worked used designed developing building'));
function safeRewrite(before: string, after: string) {
  const old = new Set(tokens(before));
  const fresh = tokens(after).filter(t => !old.has(t));
  if (!after.trim() || fresh.some(t => !wording.has(t))) return false;
  const facts = (v: string) => tokens(v).filter(t => !wording.has(t)).sort().join('|');
  if (facts(before) !== facts(after)) return false;
  const numbers = (v: string) => tokens(v).filter(t => /\d/.test(t)).join('|');
  const marks = (v: string) => v.match(/\*\*[^*]+\*\*/g)?.join('|');
  return numbers(before) === numbers(after) && marks(before) === marks(after);
}

const ORDINAL_MAP: Record<string, number> = {
  first: 0, second: 1, third: 2, fourth: 3, fifth: 4, sixth: 5,
};

const ORDINAL_PHRASE_RE = /\b(first|second|third|fourth|fifth|sixth|last|\d+)(?:st|nd|rd|th)?\s+(certificate|certifications?|cert|certs|project|projects|experience|experiences|exp|job|role|training|entry|entries|education|school|college|award|achievement|internship|internships|item)s?\b/ig;

function nounMatchesHeading(noun: string, sectionHeading: string): boolean {
  const heading = sectionHeading.toLowerCase();
  const n = noun.toLowerCase();
  if (n === 'entry' || n === 'entries' || n === 'item') return true;
  if (n.startsWith('cert')) return /certif/.test(heading);
  if (n === 'exp' || n.startsWith('experience') || n === 'job' || n === 'role') return /experience|employment|work|internship/.test(heading);
  if (n.startsWith('project')) return /project/.test(heading);
  if (n === 'school' || n === 'college' || n === 'education') return /education|academic/.test(heading);
  if (n.startsWith('internship')) return /internship|experience|training/.test(heading);
  return heading.includes(n.replace(/s$/, ''));
}

function matchOrdinalTarget(
  request: string,
  sectionHeading: string,
  entryCount: number,
  entryIndex: number,
  blockBullet = false,
): boolean {
  if (blockBullet && /\bbullets?\b/i.test(request)) return false;
  ORDINAL_PHRASE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ORDINAL_PHRASE_RE.exec(request)) !== null) {
    const rawOrd = m[1].toLowerCase();
    const noun = m[2];
    if (!nounMatchesHeading(noun, sectionHeading)) continue;
    const idx = rawOrd === 'last'
      ? entryCount - 1
      : (rawOrd in ORDINAL_MAP ? ORDINAL_MAP[rawOrd] : Number(rawOrd) - 1);
    if (Number.isInteger(idx) && idx === entryIndex) return true;
  }
  return false;
}

const MONTH_MAP: Record<string, string> = {
  january: 'jan', february: 'feb', march: 'mar', april: 'apr', june: 'jun',
  july: 'jul', august: 'aug', september: 'sep', sept: 'sep', october: 'oct',
  november: 'nov', december: 'dec',
};

function normalizeComparable(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\b(january|february|march|april|june|july|august|september|sept|october|november|december|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\.?\b/g, (m) => MONTH_MAP[m.replace(/\.$/, '')] ?? m.replace(/\.$/, ''))
    .replace(/[–—]/g, '-')
    .replace(/\s*-\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasSemanticValue(haystack: string, needle: string, strict: boolean): boolean {
  if (!needle.trim()) return false;
  if (strict) {
    // Allow natural casing, en-dash/hyphen, "to" in date ranges, and spacing differences without allowing invented facts.
    const h = normalizeComparable(haystack).replace(/\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|[a-z]+\s+)?\d{4})\s+to\s+/g, '$1 - ');
    const n = normalizeComparable(needle).replace(/\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|[a-z]+\s+)?\d{4})\s+to\s+/g, '$1 - ');
    return h.includes(n);
  }
  return normalizeComparable(haystack).includes(normalizeComparable(needle));
}

function requestMentionsField(request: string, field: 'title' | 'subtitle' | 'location' | 'date' | 'techStack'): boolean {
  if (field === 'date') {
    return /\b(?:dates?|years?|months?|timeline|duration|period|when)\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{2,4}\b|\b(?:19|20)\d{2}\b/i.test(request);
  }
  if (field === 'title') return /\b(?:title|name|heading|rename|renam)\b/i.test(request);
  if (field === 'subtitle') return /\b(?:subtitle|degree|role|position|cgpa|gpa|percentage|pct|score|grade|company|branch|course|major)\b/i.test(request);
  if (field === 'location') return /\b(?:location|loc|city|place|state|address|country)\b/i.test(request);
  return /\b(?:tech\s*stack|tech|stack|technolog\w*|tools?|frameworks?)\b/i.test(request);
}

function normalizeWs(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function stripBold(value: string): string {
  return value.replace(/\*\*([^*]+?)\*\*/g, '$1');
}

function hasVerbatim(haystack: string, needle: string, looseWs: boolean): boolean {
  if (!needle.trim()) return false;
  if (looseWs) return normalizeWs(haystack).toLowerCase().includes(normalizeWs(needle).toLowerCase());
  return haystack.includes(needle);
}

function normalizeBoldHeading(value: string): string {
  return value.toLowerCase().replace(/\bsections?$/i, '').trim().replace(/s$/, '');
}

function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    let diffs = 0;
    let first = -1;
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      diffs++;
      if (diffs === 1) first = i;
      else if (diffs === 2 && i === first + 1 && a[first] === b[i] && a[i] === b[first]) return true;
      else return false;
    }
    return diffs <= 1;
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < short.length && j < long.length) {
    if (short[i] === long[j]) { i++; j++; continue; }
    if (skipped) return false;
    skipped = true;
    j++;
  }
  return true;
}

function hasFuzzyIntent(request: string, re: RegExp, canonicalWords: string[]): boolean {
  if (re.test(request)) return true;
  const words = tokens(request).filter((w) => w.length >= 4);
  return words.some((word) => canonicalWords.some((canon) => withinOneEdit(word, canon)));
}

const BOLD_WORDS = ['highlight', 'emphasize', 'hilite'];
const UPDATE_ENTRY_WORDS = ['change', 'update', 'correct', 'modify', 'replace', 'rename', 'adjust'];
const UPDATE_BULLET_WORDS = ['rewrite', 'rephrase', 'improve', 'shorten', 'reword', 'correct', 'polish', 'revise', 'update', 'refine', 'enhance', 'simplify'];
const UPDATE_SUMMARY_WORDS = ['rewrite', 'rephrase', 'improve', 'shorten', 'reword', 'correct', 'polish', 'revise', 'update', 'change', 'summarize', 'enhance'];
const REMOVE_ENTRY_WORDS = ['remove', 'delete', 'omit'];
const ADD_SKILL_WORDS = ['include', 'append', 'insert', 'update'];
const SKILL_WORDS = ['skill', 'skills', 'frameworks', 'languages', 'tools'];
const REORDER_WORDS = ['reorder', 'arrange', 'order'];

const BOLD_VERB_RE = /\b(?:bold|high\s*light|highligh\w*|hilite|emphasiz\w*|emphasi\w*|mark|focus)\b/i;
const UPDATE_ENTRY_VERB_RE = /\b(?:change|chang|chng|update|updat|updt|edit|correct|set|make|mak|put|fix|modify|replace|rename|renam|move|adjust|call)\b/i;
const UPDATE_BULLET_VERB_RE = /\b(?:rewrite|rewrit|rephrase|improve|improv|fix|shorten|short|reword|edit|correct|polish|revise|update|updat|updt|make|mak|clean|refine|better|enhance|simplify)\b/i;
const UPDATE_SUMMARY_VERB_RE = /\b(?:rewrite|rewrit|rephrase|improve|improv|fix|shorten|short|polish|edit|reword|revise|update|updat|change|make|summarize|enhance)\b/i;
const REMOVE_ENTRY_VERB_RE = /\b(?:remove|remov|rm|delete|delet|drop|cut|take\s+out|clear|hide|omit|rid\s+of|erase|without)\b/i;
const ADD_SKILL_VERB_RE = /\b(?:add|ad|include|includ|put|append|insert|update|updat)\b/i;
const SKILL_NOUN_RE = /\b(?:skills?|skils?|tech|tools?|languages?|frameworks?|stack)\b/i;
const REORDER_VERB_RE = /\b(?:reorder|re-order|arrange|order|move|shift|swap|switch|reverse)\b/i;

const isBoldRequest = (r: string) => hasFuzzyIntent(r, BOLD_VERB_RE, BOLD_WORDS);
const isUpdateEntryRequest = (r: string) => hasFuzzyIntent(r, UPDATE_ENTRY_VERB_RE, UPDATE_ENTRY_WORDS);
const isUpdateBulletRequest = (r: string) => hasFuzzyIntent(r, UPDATE_BULLET_VERB_RE, UPDATE_BULLET_WORDS);
const isUpdateSummaryRequest = (r: string) => hasFuzzyIntent(r, UPDATE_SUMMARY_VERB_RE, UPDATE_SUMMARY_WORDS);
const isRemoveEntryRequest = (r: string) => hasFuzzyIntent(r, REMOVE_ENTRY_VERB_RE, REMOVE_ENTRY_WORDS);
const isAddSkillRequest = (r: string) => hasFuzzyIntent(r, ADD_SKILL_VERB_RE, ADD_SKILL_WORDS);
const hasSkillNoun = (r: string) => hasFuzzyIntent(r, SKILL_NOUN_RE, SKILL_WORDS);
const isReorderRequest = (r: string) => hasFuzzyIntent(r, REORDER_VERB_RE, REORDER_WORDS);

const ADD_BULLET_VERB_RE = /\b(?:add|ad|append|include|includ|insert|put|write|point|bullet|line)\b/i;
const isAddBulletRequest = (r: string) => hasFuzzyIntent(r, ADD_BULLET_VERB_RE, ADD_SKILL_WORDS);

export function checkedPatches(
  base: StructuredResume,
  ops: ResumePatchOp[],
  request: string,
  ragSources: Array<{ label: string; excerpt: string }> = [],
  onReject?: (reason: string) => void,
  recentUserMessages: string[] = [],
): StructuredResume | undefined {
  const reject = (reason: string): undefined => {
    onReject?.(reason);
    return undefined;
  };
  if (!ops.length || /\b(?:do not|don't|never|avoid|without changing)\b/i.test(request)) {
    return reject(!ops.length ? 'empty_ops' : 'negated_request');
  }
  const ragText = ragSources.map((s) => s.excerpt).filter(Boolean).join('\n');
  const grounded = ragText ? `${request}\n${ragText}` : request;
  const allowRagWs = ragText.length > 0;
  const lastUserMessage = [...recentUserMessages].reverse().find((m) => typeof m === 'string' && m.trim().length > 0) ?? '';
  const requestHasAnyOrdinal = (() => {
    ORDINAL_PHRASE_RE.lastIndex = 0;
    return ORDINAL_PHRASE_RE.test(request);
  })();
  const ids = new Set<string>();
  const directNamedEntries = base.sections.flatMap(s => s.kind === 'entries'
    ? s.entries.filter(e => contains(request, e.title)) : []);
  const usePriorContext = directNamedEntries.length === 0 && !requestHasAnyOrdinal && Boolean(lastUserMessage);
  const targetRequest = usePriorContext ? lastUserMessage : request;
  const namedEntries = directNamedEntries.length
    ? directNamedEntries
    : (usePriorContext
      ? base.sections.flatMap(s => s.kind === 'entries' ? s.entries.filter(e => contains(lastUserMessage, e.title)) : [])
      : []);
  const general = /\b(?:resume|cv|all bullets|all sections)\b/i.test(request);
  const allBold = ops.every(o => o && typeof o === 'object' && o.type === 'bold_phrases');
  const effectiveOps: ResumePatchOp[] = [];
  for (const op of ops) {
    if (!op || typeof op !== 'object') return reject('invalid_op');
    if (op.type === 'update_summary') {
      if (ids.has('summary') || !base.summary || !isUpdateSummaryRequest(request) || typeof op.summary !== 'string' || op.summary.length > 600 ||
          !/\b(?:summary|profile|objective)\b/i.test(request) || !safeRewrite(base.summary, op.summary)) return reject('update_summary_rejected');
      ids.add('summary');
      effectiveOps.push(op);
    } else if (op.type === 'bold_phrases' && !op.targetId) {
      if (!isBoldRequest(request) || !Array.isArray(op.phrases) || !op.phrases.length || op.phrases.length > 40) return reject('bold_no_verb_or_phrases');
      const phrases = op.phrases;
      if (!phrases.every(p => typeof p === 'string' && p.trim().length >= 2 && p.trim().length <= 120)) return reject('bold_phrase_length');
      const targetHeading = typeof op.sectionHeading === 'string' ? normalizeBoldHeading(op.sectionHeading) : '';
      const entryTitle = typeof op.entryTitle === 'string' ? op.entryTitle.trim() : '';
      if (/summary|profile/i.test(targetHeading) && !entryTitle) {
        if (!base.summary || !/\b(?:summary|profile)\b/i.test(request) || ids.has('bold:summary')) return reject('bold_summary_scope');
        const plainSummary = normalizeWs(stripBold(base.summary)).toLowerCase();
        const valid = phrases.filter(p => plainSummary.includes(normalizeWs(stripBold(p)).toLowerCase()));
        if (!valid.length || valid.length !== phrases.length) return reject('bold_summary_unmatched_phrase');
        ids.add('bold:summary');
        effectiveOps.push({ ...op, phrases: valid.map(p => stripBold(p).trim()) });
        continue;
      }
      const secIdx = targetHeading
        ? base.sections.findIndex(s => s.kind === 'entries' && s.heading.toLowerCase().includes(targetHeading))
        : base.sections.findIndex(s => s.kind === 'entries' && tokens(s.heading).some(t => contains(request, t) || contains(request, t.replace(/s$/, ''))));
      if (secIdx < 0) return reject('bold_section_not_found');
      const sec = base.sections[secIdx];
      if (sec?.kind !== 'entries') return reject('bold_section_not_entries');
      const key = `bold:${secIdx}:${entryTitle.toLowerCase() || '*'}`;
      if (ids.has(key)) return reject('bold_duplicate_section');
      ids.add(key);
      const scope = tokens(sec.heading).some(t => contains(request, t) || contains(request, t.replace(/s$/, '')));
      if (!scope && !general && !entryTitle) return reject('bold_section_out_of_scope');
      const matchingEntries = entryTitle
        ? sec.entries.filter(e => e.title.toLowerCase().includes(entryTitle.toLowerCase()))
        : sec.entries;
      if (!matchingEntries.length) return reject('bold_entry_not_found');
      if (namedEntries.length && matchingEntries.some(e => !namedEntries.includes(e))) return reject('bold_wrong_entry');
      const sectionCorpus = normalizeWs(stripBold(
        matchingEntries.map(e => [...e.bullets, e.techStack ?? ''].join('\n')).join('\n'),
      )).toLowerCase();
      if (!phrases.every(p => sectionCorpus.includes(normalizeWs(stripBold(p)).toLowerCase()))) return reject('bold_phrase_not_in_section');
      effectiveOps.push({ ...op, sectionHeading: sec.heading, phrases: phrases.map(p => stripBold(p).trim()) });
    } else if (op.type === 'update_bullet' || op.type === 'add_bullet' || op.type === 'remove_bullet' || op.type === 'update_entry_link' || op.type === 'bold_phrases' || op.type === 'update_entry' || op.type === 'remove_entry') {
      const m = typeof op.targetId === 'string' && /^S(\d+)\.E(\d+)(?:\.B(\d+)|\.(T))?$/.exec(op.targetId);
      if (!m || ids.has(op.targetId!)) return reject('invalid_or_duplicate_target');
      ids.add(op.targetId!);
      const section = base.sections[+m[1]];
      if (section?.kind !== 'entries') return reject('target_not_entries');
      const entry = section.entries[+m[2]];
      if (!entry) return reject('target_entry_missing');
      const text = m[4] ? entry.techStack : m[3] ? entry.bullets[+m[3]] : undefined;
      if ((m[3] || m[4]) && !text) return reject('target_text_missing');
      const named = contains(request, entry.title) || (usePriorContext && contains(lastUserMessage, entry.title));
      const ordinalTarget = matchOrdinalTarget(request, section.heading, section.entries.length, +m[2], op.type === 'remove_entry')
        || (usePriorContext && matchOrdinalTarget(lastUserMessage, section.heading, section.entries.length, +m[2], op.type === 'remove_entry'));
      const ordinalRemove = op.type === 'remove_entry' && !text && ops.length === 1 && ordinalTarget;
      const sectionBold = (op.type === 'bold_phrases' || (op.type === 'update_bullet' && isBoldRequest(request)))
        && !namedEntries.length
        && tokens(section.heading).some(t => contains(targetRequest, t) || contains(targetRequest, t.replace(/s$/, '')));
      if (namedEntries.length && !namedEntries.includes(entry)) return reject('wrong_named_entry');
      if (namedEntries.length > 1 && !general && !request.includes(op.targetId!)) return reject('ambiguous_named_entries');
      if (!named && !ordinalTarget && !sectionBold && section.entries.length > 1 && !general && !request.includes(op.targetId!) &&
          !request.match(/"([^"]+)"/)) return reject('target_not_specified');
      const scope = tokens(section.heading).some(t => contains(targetRequest, t) || contains(targetRequest, t.replace(/s$/, '')));
      const quoted = text && request.match(/"([^"]+)"/)?.[1];
      if (quoted && !text?.includes(quoted)) return reject('quoted_mismatch');
      if (!named && !quoted && base.summary && contains(request,'summary') && !scope) return reject('summary_scope_mismatch');
      if (!named && !ordinalTarget && !scope && !quoted && !general && !request.includes(op.targetId!)) return reject('out_of_scope');
      if (op.type === 'remove_bullet') {
        if (!m[3] || m[4] || !isRemoveEntryRequest(request) || !/\b(?:bullet|point|line|item)s?\b/i.test(request)) {
          return reject('remove_bullet_invalid');
        }
        const entryKey = `rm-bullet:S${m[1]}.E${m[2]}`;
        if (ids.has(entryKey)) return reject('remove_bullet_multiple_same_entry');
        ids.add(entryKey);
        const ordinal = request.match(/\b(first|second|third|fourth|fifth|last|\d+)(?:st|nd|rd|th)?\s+(?:bullet|point|line)\b/i);
        if (ordinal) {
          const rawOrd = ordinal[1].toLowerCase();
          const expected = rawOrd === 'last'
            ? entry.bullets.length - 1
            : (rawOrd in ORDINAL_MAP ? ORDINAL_MAP[rawOrd] : Number(rawOrd) - 1);
          if (Number.isInteger(expected) && +m[3] !== expected) return reject('remove_bullet_wrong_ordinal');
        }
        effectiveOps.push(op);
      } else if (op.type === 'update_entry_link') {
        if (text || typeof op.label !== 'string' || !op.label.trim() || typeof op.url !== 'string' || !op.url.trim()) {
          return reject('update_entry_link_invalid');
        }
        if (!/^(https?:\/\/|mailto:)/i.test(op.url.trim()) || !hasSemanticValue(grounded, op.url.trim(), false)) {
          return reject('update_entry_link_ungrounded');
        }
        effectiveOps.push(op);
      } else if (op.type === 'add_bullet') {
        if (text || ops.length !== 1 || !isAddBulletRequest(request) || typeof op.text !== 'string') return reject('add_bullet_invalid');
        const cleaned = op.text.trim().replace(/^[•\-*]\s+/, '');
        if (cleaned.length < 8 || cleaned.length > 450 || entry.bullets.length >= 10) return reject('add_bullet_length');
        // Allow grammar/clarity polishing of the user's stated idea, while blocking invented numbers or metrics.
        const allowedNumbers = new Set(
          `${request} ${ragText} ${entry.title} ${entry.techStack ?? ''} ${entry.bullets.join(' ')}`
            .match(/\d+(?:\.\d+)?%?/g) ?? [],
        );
        const inventedNumber = (cleaned.match(/\d+(?:\.\d+)?%?/g) ?? []).some((n) => !allowedNumbers.has(n));
        if (inventedNumber) return reject('add_bullet_invented_number');
        effectiveOps.push({ ...op, text: cleaned });
      } else if (op.type === 'bold_phrases') {
        if (!isBoldRequest(request) || !Array.isArray(op.phrases) || !op.phrases.length || op.phrases.length > 40) return reject('bold_target_invalid');
        const targetCorpus = normalizeWs(stripBold(text ?? [...entry.bullets, entry.techStack ?? ''].join('\n'))).toLowerCase();
        if (!op.phrases.every(p => typeof p === 'string' && p.trim().length >= 2 && p.trim().length <= 120 && targetCorpus.includes(normalizeWs(stripBold(p)).toLowerCase()))) return reject('bold_phrase_not_in_target');
        effectiveOps.push({ ...op, phrases: op.phrases.map(p => stripBold(p).trim()) });
      } else if (op.type === 'update_bullet') {
        if (!text || typeof op.text !== 'string' || op.text.length > (m[4] ? 320 : 450)) return reject('update_bullet_length');
        const boldOnly = isBoldRequest(request)
          && normalizeWs(stripBold(text)) === normalizeWs(stripBold(op.text))
          && op.text.includes('**')
          && (text.match(/\*\*[^*]+\*\*/g) ?? []).every(span => op.text!.includes(span));
        if (!boldOnly) {
          if (!safeRewrite(text, op.text)) return reject('update_bullet_unsafe_rewrite');
          if (!isUpdateBulletRequest(request)) return reject('update_bullet_no_verb');
        }
        const ordinal = request.match(/\b(first|second|third|fourth|fifth|\d+)(?:st|nd|rd|th)?\s+bullet\b/i);
        if (ordinal && +m[3] !== (Number(ordinal[1]) || ['','first','second','third','fourth','fifth'].indexOf(ordinal[1].toLowerCase())) - 1) return reject('update_bullet_wrong_ordinal');
        effectiveOps.push(op);
      } else if (op.type === 'remove_entry') {
        if (text || ops.length !== 1 || !isRemoveEntryRequest(request)) return reject('remove_entry_invalid');
        if (!ordinalRemove) {
          if (/\b(?:bullet|point|line)s?\b/i.test(request) && !/\bentry\b/i.test(request)) return reject('remove_entry_is_bullet');
          if (!named) return reject('remove_entry_unnamed');
        }
        effectiveOps.push(op);
      } else {
        if (text || (!named && !ordinalTarget) || !isUpdateEntryRequest(request)) return reject('update_entry_invalid');
        const fields = (['title','subtitle','location','date','techStack','bullets'] as const).filter((k) => {
          const val = op[k];
          if (val === undefined || val === null) return false;
          if (k === 'bullets') {
            if (!Array.isArray(val) || val.length === 0) return false;
            return JSON.stringify(val) !== JSON.stringify(entry.bullets);
          }
          if (typeof val !== 'string') return true;
          const cur = entry[k] ?? '';
          if (!val.trim() && !cur.trim()) return false;
          return normalizeComparable(val) !== normalizeComparable(cur);
        });
        if (fields.length !== 1 || fields[0] === 'bullets') return reject('update_entry_fields:' + fields.join(','));
        const field = fields[0], value = op[field];
        if (typeof value !== 'string' || !value.trim()) return reject(`update_entry_empty:${field}`);
        if (!requestMentionsField(request, field)) return reject(`update_entry_unrequested:${field}`);
        if (!hasSemanticValue(grounded, value, !allowRagWs)) return reject(`update_entry_ungrounded:${field}`);
        effectiveOps.push({
          type: 'update_entry',
          targetId: op.targetId,
          entryTitle: op.entryTitle || entry.title,
          [field]: value,
        });
      }
    } else if (op.type === 'reorder_entries') {
      if (ops.length !== 1 || !isReorderRequest(request) || typeof op.sectionHeading !== 'string' || !Array.isArray(op.order)) {
        return reject('reorder_entries_invalid');
      }
      const sec = base.sections.find((s) => s.kind === 'entries' && s.heading.toLowerCase().includes(normalizeBoldHeading(op.sectionHeading)));
      if (!sec || sec.kind !== 'entries') return reject('reorder_entries_section_missing');
      const scope = tokens(sec.heading).some((t) => contains(request, t) || contains(request, t.replace(/s$/, '')));
      if (!scope) return reject('reorder_entries_out_of_scope');
      if (op.order.length !== sec.entries.length) return reject('reorder_entries_count');
      const used = new Set<number>();
      const canonicalOrder: string[] = [];
      for (const token of op.order) {
        const raw = String(token ?? '').trim();
        let idx = -1;
        if (/^\d+$/.test(raw)) idx = Number(raw) - 1;
        else {
          const target = /^S\d+\.E(\d+)$/.exec(raw);
          if (target) idx = Number(target[1]);
          else idx = sec.entries.findIndex((e, i) => !used.has(i) && (e.title.toLowerCase() === raw.toLowerCase() || e.title.toLowerCase().includes(raw.toLowerCase())));
        }
        if (idx < 0 || idx >= sec.entries.length || used.has(idx)) return reject('reorder_entries_invalid_permutation');
        used.add(idx);
        canonicalOrder.push(sec.entries[idx].title);
      }
      effectiveOps.push({ type: 'reorder_entries', sectionHeading: sec.heading, order: canonicalOrder });
    } else if (op.type === 'reorder_sections') {
      if (ops.length !== 1 || !isReorderRequest(request) || !Array.isArray(op.order)) return reject('reorder_invalid');
      if (op.order.length !== base.sections.length || new Set(op.order).size !== op.order.length) return reject('reorder_count');
      let last = -1;
      for (const heading of op.order) {
        if (!base.sections.some(s => s.heading === heading)) return reject('reorder_unknown_heading');
        const index = request.toLowerCase().indexOf(heading.toLowerCase());
        if (index <= last) return reject('reorder_order_mismatch');
        last = index;
      }
      return {...base, sections: op.order.map(h => base.sections.find(s => s.heading === h)!)};
    } else if (op.type === 'add_entry') {
      if (ops.length !== 1 || !/\b(?:add|ad|insert|include|put|create|new)\b/i.test(request) || !op.entry || typeof op.sectionHeading !== 'string') return reject('add_entry_invalid');
      const section = base.sections.find(s => s.kind === 'entries' && s.heading.toLowerCase().includes(op.sectionHeading.toLowerCase()));
      if (section?.heading !== op.sectionHeading) return reject('add_entry_heading_mismatch');
      if (!section || !contains(request, section.heading.replace(/s$/i, ''))) return reject('add_entry_out_of_scope');
      const e = op.entry;
      if (!Array.isArray(e.bullets) || e.links?.length || !e.title || e.bullets.length > 10) return reject('add_entry_shape');
      if (e.title.length > 140 || (e.subtitle?.length ?? 0) > 180 || (e.date?.length ?? 0) > 60 ||
          (e.location?.length ?? 0) > 80 || (e.techStack?.length ?? 0) > 320 || e.bullets.some(b => typeof b !== 'string' || b.length > 450)) return reject('add_entry_length');
      if (![e.title,e.subtitle,e.location,e.date,e.techStack,...e.bullets].every(value =>
        value === undefined || (typeof value === 'string' && value.trim() && hasVerbatim(grounded, value, allowRagWs)))) return reject('add_entry_ungrounded');
      effectiveOps.push(op);
    } else if (op.type === 'remove_skill') {
      if (typeof op.category !== 'string' || typeof op.skill !== 'string' || !isRemoveEntryRequest(request)) {
        return reject('remove_skill_invalid');
      }
      const s = base.sections.find((sec) => sec.kind === 'skills');
      const catNeedle = op.category.trim().toLowerCase();
      const row = s?.kind === 'skills'
        ? (s.skills.find((r) => r.category.toLowerCase() === catNeedle)
          ?? s.skills.find((r) => r.category.toLowerCase().includes(catNeedle) || catNeedle.includes(r.category.toLowerCase())))
        : undefined;
      if (!row || !row.items.toLowerCase().includes(op.skill.trim().toLowerCase())) {
        return reject('remove_skill_ungrounded');
      }
      const rowItems = row.items.split(',').map((i) => i.trim()).filter(Boolean);
      const reqMatchesCategory = tokens(row.category).some((t) => t.length >= 3 && (contains(request, t) || contains(request, t.replace(/s$/, ''))));
      if (!contains(request, op.skill) && !(reqMatchesCategory && rowItems.length === 1)) {
        return reject('remove_skill_ungrounded');
      }
      effectiveOps.push({ ...op, category: row.category });
    } else if (op.type === 'remove_skill_category') {
      if (typeof op.category !== 'string' || !op.category.trim() || !isRemoveEntryRequest(request)) {
        return reject('remove_skill_category_invalid');
      }
      const s = base.sections.find((sec) => sec.kind === 'skills');
      if (s?.kind !== 'skills') return reject('remove_skill_category_missing');
      if (s.skills.length <= 1 && base.sections.length <= 1) return reject('remove_section_last');
      const catNeedle = op.category.trim().toLowerCase();
      const matches = s.skills.filter((r) => r.category.toLowerCase() === catNeedle);
      const loose = matches.length ? matches : s.skills.filter((r) => {
        const rc = r.category.toLowerCase();
        return rc.includes(catNeedle) || catNeedle.includes(rc);
      });
      const row = loose.length === 1 ? loose[0] : undefined;
      if (!row) return reject('remove_skill_category_missing');
      const reqMatchesCategory = tokens(row.category).some((t) => t.length >= 3 && (contains(request, t) || contains(request, t.replace(/s$/, ''))));
      const reqMatchesItem = row.items.split(',').some((item) => item.trim().length >= 2 && contains(request, item.trim()));
      if (!reqMatchesCategory && !reqMatchesItem) return reject('remove_skill_category_ungrounded');
      effectiveOps.push({ ...op, category: row.category });
    } else if (op.type === 'rename_skill_category') {
      if (typeof op.category !== 'string' || typeof op.newCategory !== 'string' || !op.newCategory.trim() || !isUpdateEntryRequest(request)) {
        return reject('rename_skill_category_invalid');
      }
      const s = base.sections.find((sec) => sec.kind === 'skills');
      const catNeedle = op.category.trim().toLowerCase();
      const row = s?.kind === 'skills'
        ? (s.skills.find((r) => r.category.toLowerCase() === catNeedle)
          ?? s.skills.find((r) => r.category.toLowerCase().includes(catNeedle) || catNeedle.includes(r.category.toLowerCase())))
        : undefined;
      if (!row || !hasSemanticValue(request, op.newCategory, false)) return reject('rename_skill_category_ungrounded');
      effectiveOps.push({ ...op, category: row.category });
    } else if (op.type === 'remove_section') {
      if (typeof op.sectionHeading !== 'string' || !op.sectionHeading.trim() || !isRemoveEntryRequest(request)) {
        return reject('remove_section_invalid');
      }
      if (base.sections.length <= 1) return reject('remove_section_last');
      const sec = base.sections.find((s) => s.heading.toLowerCase() === op.sectionHeading.trim().toLowerCase())
        ?? base.sections.find((s) => s.heading.toLowerCase().includes(normalizeBoldHeading(op.sectionHeading)));
      if (!sec) return reject('remove_section_missing');
      const reqMatches = tokens(sec.heading).some((t) => t.length >= 3 && (contains(request, t) || contains(request, t.replace(/s$/, ''))));
      if (!reqMatches) return reject('remove_section_ungrounded');
      effectiveOps.push({ ...op, sectionHeading: sec.heading });
    } else if (op.type === 'remove_contact') {
      if (typeof op.label !== 'string' || !op.label.trim() || !isRemoveEntryRequest(request)) {
        return reject('remove_contact_invalid');
      }
      const needle = op.label.trim().toLowerCase();
      const contact = base.contacts.find((c) => c.label.toLowerCase() === needle || c.label.toLowerCase().includes(needle));
      if (!contact) return reject('remove_contact_missing');
      const lbl = contact.label.toLowerCase();
      const aliasHit = contains(request, contact.label)
        || (/mobile|phone/.test(lbl) && /\b(?:mobile|phone|number|contact|cell|tel)\b/i.test(request))
        || (/mail/.test(lbl) && /\b(?:e-?mail|mail)\b/i.test(request))
        || (/linkedin/.test(lbl) && /\blinkedin\b/i.test(request))
        || (/github/.test(lbl) && /\bgithub\b/i.test(request));
      if (!aliasHit) return reject('remove_contact_ungrounded');
      effectiveOps.push({ ...op, label: contact.label });
    } else if (op.type === 'update_name') {
      if (typeof op.name !== 'string' || !op.name.trim() || op.name.trim().length > 100 || !isUpdateEntryRequest(request)) {
        return reject('update_name_invalid');
      }
      if (!hasSemanticValue(request, op.name, false)) return reject('update_name_ungrounded');
      effectiveOps.push(op);
    } else if (op.type === 'add_skill_category') {
      if (typeof op.category !== 'string' || typeof op.items !== 'string' || !isAddSkillRequest(request) || !hasSkillNoun(request)) {
        return reject('add_skill_category_invalid');
      }
      const category = op.category.trim();
      const items = op.items.split(',').map((i) => i.trim()).filter(Boolean);
      if (!category || !items.length || op.items.length > 320 || !contains(grounded, category) || !items.every((i) => contains(grounded, i))) {
        return reject('add_skill_category_ungrounded');
      }
      effectiveOps.push(op);
    } else if (op.type === 'update_contact') {
      if (typeof op.label !== 'string' || typeof op.value !== 'string' || !op.label.trim() || !op.value.trim()) {
        return reject('update_contact_invalid');
      }
      if (!isUpdateEntryRequest(request) && !isAddSkillRequest(request)) return reject('update_contact_no_verb');
      if (!hasSemanticValue(grounded, op.value, false)) return reject('update_contact_ungrounded');
      if (op.url && !hasSemanticValue(grounded, op.url, false)) return reject('update_contact_url_ungrounded');
      effectiveOps.push(op);
    } else if (op.type === 'rename_section') {
      if (typeof op.sectionHeading !== 'string' || typeof op.newHeading !== 'string' || !op.newHeading.trim() || !isUpdateEntryRequest(request)) {
        return reject('rename_section_invalid');
      }
      const sec = base.sections.find((s) => s.heading.toLowerCase().includes(normalizeBoldHeading(op.sectionHeading)));
      if (!sec || !hasSemanticValue(request, op.newHeading, false)) return reject('rename_section_ungrounded');
      effectiveOps.push({ ...op, sectionHeading: sec.heading });
    } else if (op.type === 'upsert_skill') {
      if (typeof op.items !== 'string' || typeof op.category !== 'string' ||
          !isAddSkillRequest(request) || !hasSkillNoun(request)) return reject('upsert_skill_invalid');
      const s = base.sections.find(s => s.kind === 'skills');
      if (s?.kind !== 'skills' || (op.sectionHeading && op.sectionHeading !== s.heading)) return reject('upsert_skill_section');
      const row = s.skills.find(r => r.category === op.category);
      if (!row || !op.items.startsWith(row.items + ',') || op.items.length > 320) return reject('upsert_skill_prefix');
      if (!op.items.slice(row.items.length+1).split(',').every(item => contains(grounded, item))) return reject('upsert_skill_ungrounded');
      effectiveOps.push(op);
    } else return reject('unknown_op');
  }
  const result = applyResumePatches(base, effectiveOps);
  if (allBold && result.applied > 0) return result.resumeData;
  if (result.applied !== effectiveOps.length) return reject(allBold ? 'bold_already_applied' : 'partial_apply');
  return result.resumeData;
}
