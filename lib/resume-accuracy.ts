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
  const input = request.trim().replace(/\s+in (?:my |the )?(skills|experience|education|projects|summary)(?: section)?[.!]?$/i, '');
  const suffix = request.trim().slice(input.length).match(/(skills|experience|education|projects|summary)/i)?.[1];
  const match = input.match(/^(?:please\s+)?(?:replace|change|correct|update)\s+(?:(?:my\s+)?(graduation year|education|summary|projects?|experience|skills?|name|email|phone|location|date)\s+from\s+)?(?:"([^"]+)"|“([^”]+)”|(.+?))\s+(?:with|to)\s+(?:"([^"]+)"|“([^”]+)”|(.+?))\.?$/i);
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

function matchOrdinalRemoval(
  request: string,
  sectionHeading: string,
  entryCount: number,
  entryIndex: number,
): boolean {
  if (/\bbullets?\b/i.test(request)) return false;
  const trimmed = request.trim();
  const match = trimmed.match(
    /^(?:please\s+)?(?:remove|delete)\s+(?:the\s+)?(first|second|third|fourth|fifth|last|\d+)(?:st|nd|rd|th)?\s+(certificate|certification|project|experience|training|entry|education|award|achievement|internship)s?(?=$|[.!?,]|\s+and\s+)/i,
  );
  if (!match) return false;
  const rawOrd = match[1].toLowerCase();
  const noun = match[2].toLowerCase();
  const heading = sectionHeading.toLowerCase();
  const nounMatches = noun === 'entry'
    || (noun === 'certificate' || noun === 'certification' ? /certif/.test(heading) : heading.includes(noun));
  if (!nounMatches) return false;
  const map: Record<string, number> = { first: 0, second: 1, third: 2, fourth: 3, fifth: 4 };
  const idx = rawOrd === 'last'
    ? entryCount - 1
    : (rawOrd in map ? map[rawOrd] : Number(rawOrd) - 1);
  return Number.isInteger(idx) && idx === entryIndex;
}

export function checkedPatches(base: StructuredResume, ops: ResumePatchOp[], request: string) {
  if (!ops.length || /\b(?:do not|don't|never|avoid|without changing)\b/i.test(request)) return;
  const ids = new Set<string>();
  const namedEntries = base.sections.flatMap(s => s.kind === 'entries'
    ? s.entries.filter(e => contains(request, e.title)) : []);
  const general = /\b(?:resume|cv|all bullets|all sections)\b/i.test(request);
  for (const op of ops) {
    if (!op || typeof op !== 'object') return;
    if (op.type === 'update_summary') {
      if (ids.has('summary') || !base.summary || !/\b(rewrite|fix|improve|shorten|polish|edit|reword|revise)\b/i.test(request) || typeof op.summary !== 'string' || op.summary.length > 600 ||
          !/\b(?:summary|profile)\b/i.test(request) || !safeRewrite(base.summary, op.summary)) return;
      ids.add('summary');
    } else if (op.type === 'update_bullet' || op.type === 'bold_phrases' || op.type === 'update_entry' || op.type === 'remove_entry') {
      const m = typeof op.targetId === 'string' && /^S(\d+)\.E(\d+)(?:\.B(\d+)|\.(T))?$/.exec(op.targetId);
      if (!m || ids.has(op.targetId!)) return;
      ids.add(op.targetId!);
      const section = base.sections[+m[1]];
      if (section?.kind !== 'entries') return;
      const entry = section.entries[+m[2]];
      if (!entry) return;
      const text = m[4] ? entry.techStack : m[3] ? entry.bullets[+m[3]] : undefined;
      if ((m[3] || m[4]) && !text) return;
      const named = contains(request, entry.title);
      const ordinalRemove = op.type === 'remove_entry' && !text && ops.length === 1
        && matchOrdinalRemoval(request, section.heading, section.entries.length, +m[2]);
      if (namedEntries.length && !namedEntries.includes(entry)) return;
      if (namedEntries.length > 1 && !general && !request.includes(op.targetId!)) return;
      if (!named && !ordinalRemove && section.entries.length > 1 && !general && !request.includes(op.targetId!) &&
          !request.match(/"([^"]+)"/)) return;
      const scope = tokens(section.heading).some(t => contains(request, t) || contains(request, t.replace(/s$/, '')));
      const quoted = text && request.match(/"([^"]+)"/)?.[1];
      if (quoted && !text?.includes(quoted)) return;
      if (!named && !quoted && base.summary && contains(request,'summary') && !scope) return;
      if (!named && !ordinalRemove && !scope && !quoted && !general && !request.includes(op.targetId!)) return;
      if (op.type === 'bold_phrases') {
        if (!/\b(?:bold|highlight|emphasize)\b/i.test(request) || !Array.isArray(op.phrases) ||
            !op.phrases.every(p => typeof p === 'string' && contains(request,p))) return;
      } else if (op.type === 'update_bullet') {
        if (!text || typeof op.text !== 'string' || op.text.length > (m[4] ? 320 : 450) || !safeRewrite(text, op.text)) return;
        if (!/\b(?:rewrite|improve|fix|shorten|reword|edit|correct|polish|revise)\b/i.test(request)) return;
        const ordinal = request.match(/\b(first|second|third|fourth|fifth|\d+)(?:st|nd|rd|th)?\s+bullet\b/i);
        if (ordinal && +m[3] !== (Number(ordinal[1]) || ['','first','second','third','fourth','fifth'].indexOf(ordinal[1].toLowerCase())) - 1) return;
      } else if (op.type === 'remove_entry') {
        if (text || ops.length !== 1) return;
        if (!ordinalRemove) {
          if (!named) return;
          const strippedTrailing = request.trim().replace(/\s+and\s+(?:fit|make|compact|adjust|download|export|save)\b.*$/i, '');
          const target = strippedTrailing.replace(/^(?:please )?(?:remove|delete) (?:the )?(?:(?:project|experience|certificate|certification|training|entry) (?:at |for )?)?/i, '');
          if (target === strippedTrailing || target.replace(/[.!]$/, '').toLowerCase() !== entry.title.toLowerCase()) return;
        }
      } else {
        if (text || !named || !/\b(?:change|update|correct|set)\b/i.test(request)) return;
        const fields = (['title','subtitle','location','date','techStack','bullets'] as const).filter(k => op[k] !== undefined);
        if (fields.length !== 1 || fields[0] === 'bullets') return;
        const field = fields[0], value = op[field];
        if (typeof value !== 'string' || !value.trim() || !request.includes(value) ||
            !contains(request, field === 'techStack' ? 'tech stack' : field)) return;
      }
    } else if (op.type === 'reorder_sections') {
      if (ops.length !== 1 || !/\b(?:reorder|arrange)\b/i.test(request) || !Array.isArray(op.order)) return;
      if (op.order.length !== base.sections.length || new Set(op.order).size !== op.order.length) return;
      let last = -1;
      for (const heading of op.order) {
        if (!base.sections.some(s => s.heading === heading)) return;
        const index = request.toLowerCase().indexOf(heading.toLowerCase());
        if (index <= last) return;
        last = index;
      }
      return {...base, sections: op.order.map(h => base.sections.find(s => s.heading === h)!)};
    } else if (op.type === 'add_entry') {
      if (ops.length !== 1 || !/\badd\b/i.test(request) || !op.entry || typeof op.sectionHeading !== 'string') return;
      const section = base.sections.find(s => s.kind === 'entries' && s.heading.toLowerCase().includes(op.sectionHeading.toLowerCase()));
      if (section?.heading !== op.sectionHeading) return;
      if (!section || !contains(request, section.heading.replace(/s$/i, ''))) return;
      const e = op.entry;
      if (!Array.isArray(e.bullets) || e.links?.length || !e.title || e.bullets.length > 10) return;
      if (e.title.length > 140 || (e.subtitle?.length ?? 0) > 180 || (e.date?.length ?? 0) > 60 ||
          (e.location?.length ?? 0) > 80 || (e.techStack?.length ?? 0) > 320 || e.bullets.some(b => typeof b !== 'string' || b.length > 450)) return;
      if (![e.title,e.subtitle,e.location,e.date,e.techStack,...e.bullets].every(value =>
        value === undefined || (typeof value === 'string' && value.trim() && request.includes(value)))) return;
    } else if (op.type === 'upsert_skill') {
      if (ops.length !== 1 || typeof op.items !== 'string' || typeof op.category !== 'string' ||
          !/\b(?:add|include)\b/i.test(request) || !/\bskills?\b/i.test(request)) return;
      const s = base.sections.find(s => s.kind === 'skills');
      if (s?.kind !== 'skills' || (op.sectionHeading && op.sectionHeading !== s.heading)) return;
      const row = s.skills.find(r => r.category === op.category);
      if (!row || !op.items.startsWith(row.items + ',') || op.items.length > 320) return;
      if (!op.items.slice(row.items.length+1).split(',').every(item => contains(request,item))) return;
    } else return;
  }
  const result = applyResumePatches(base, ops);
  return result.applied === ops.length ? result.resumeData : undefined;
}
