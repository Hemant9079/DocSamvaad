import type { ResumeStyle, StructuredResume } from './resume-document';
import { structuredResumeToPlainText } from './resume-document.ts';
import { splitLatexDocument, validateTailoredLatex } from './latex.ts';

export type ReviewChange = { label: string; before: string; after: string };
export type RequestReview = (
  changes: ReviewChange[],
  note?: string,
  onApply?: (selection: number[]) => Promise<void>,
) => Promise<number[]>;

type Edit = {
  updatedResume?: StructuredResume;
  updatedLatex?: string;
  stylePatch?: Partial<ResumeStyle>;
  cvFileName?: string;
};
type Original = { resume?: StructuredResume; text: string; latex: string; style: ResumeStyle; name: string };
type Path = (string | number)[];

function display(value: unknown): string {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(display).join('\n');
  if (typeof value === 'object') return Object.values(value).filter(Boolean).map(display).join(' · ');
  return String(value);
}

function fieldLabel(key: string) {
  return key.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
}

// Each selection writes only to a fresh copy of the original. Never trust model summaries as patches.
export function planReview(original: Original, proposal: Edit) {
  const changes: ReviewChange[] = [];
  const actions: ((edit: Edit) => void)[] = [];
  function add(label: string, before: unknown, after: unknown, apply: (edit: Edit) => void, force = false) {
    if (!force && JSON.stringify(before) === JSON.stringify(after)) return;
    changes.push({label, before: display(before), after: display(after)});
    actions.push(apply);
  }
  function field(path: Path, label: string, before: unknown, after: unknown) {
    add(label, before, after, edit => {
      const resume = edit.updatedResume ??= structuredClone(original.resume!);
      let target = resume as unknown as Record<string, unknown>;
      for (const key of path.slice(0,-1)) target = target[key] as Record<string, unknown>;
      const last = path[path.length-1];
      if (after === undefined) delete target[last];
      else target[last] = structuredClone(after);
    });
  }
  const base = original.resume, proposed = proposal.updatedResume;
  if (proposed && !base) {
    add('Create editable CV', original.text, structuredResumeToPlainText(proposed), edit => {
      edit.updatedResume = structuredClone(proposed);
    }, true);
  } else if (proposed && base) {
    field(['name'], 'Name', base.name, proposed.name);
    field(['summary'], 'Summary', base.summary, proposed.summary);
    if (base.contacts.length !== proposed.contacts.length) field(['contacts'], 'Contact details', base.contacts, proposed.contacts);
    else proposed.contacts.forEach((c,i) => field(['contacts',i], c.label, base.contacts[i], c));
    // Structural edits must stay atomic so indices cannot point at another entry.
    if (base.sections.length !== proposed.sections.length || proposed.sections.some((s,i) =>
        s.kind !== base.sections[i].kind || s.heading !== base.sections[i].heading)) {
      field(['sections'], 'Section order and content', base.sections, proposed.sections);
    } else proposed.sections.forEach((s,i) => {
      const prev = base.sections[i];
      if (s.kind === 'skills' && prev.kind === 'skills') {
        const path: Path = ['sections',i,'skills'];
        if (s.skills.length !== prev.skills.length) field(path, s.heading, prev.skills, s.skills);
        else s.skills.forEach((row,j) => field([...path,j], s.heading + ' · ' + row.category, prev.skills[j], row));
      } else if (s.kind === 'entries' && prev.kind === 'entries') {
        const path: Path = ['sections',i,'entries'];
        if (s.entries.length !== prev.entries.length) {
          field(path, s.heading, prev.entries, s.entries);
          return;
        }
        s.entries.forEach((entry,j) => {
          const old = prev.entries[j];
          const label = s.heading + ' · ' + old.title + ' · ';
          for (const key of ['title','subtitle','location','date','techStack','links'] as const)
            field([...path,j,key], label + fieldLabel(key), old[key], entry[key]);
          if (entry.bullets.length !== old.bullets.length)
            field([...path,j,'bullets'], label + 'Bullets', old.bullets, entry.bullets);
          else entry.bullets.forEach((line,k) =>
            field([...path,j,'bullets',k], label + 'Bullet ' + (k+1), old.bullets[k], line));
        });
      }
    });
  }
  if (proposal.updatedLatex) {
    const before = original.latex.split('\n'), after = proposal.updatedLatex.split('\n');
    if (before.length !== after.length) throw new Error('The source layout changed. Request a smaller edit.');
    after.forEach((line,i) => add('LaTeX · Line ' + (i+1), before[i], line, edit => {
      const lines = (edit.updatedLatex ?? original.latex).split('\n');
      lines[i] = line;
      edit.updatedLatex = lines.join('\n');
    }));
  }
  for (const [key,value] of Object.entries(proposal.stylePatch ?? {})) {
    add(fieldLabel(key), original.style[key as keyof ResumeStyle], value, edit => {
      edit.stylePatch = {...edit.stylePatch, [key]: value};
    });
  }
  if (proposal.cvFileName) add('File name', original.name, proposal.cvFileName, edit => {
    edit.cvFileName = proposal.cvFileName;
  });
  function apply(selected: number[]) {
    const result: Edit = {};
    for (const index of new Set(selected)) actions[index](result);
    if (result.updatedLatex !== undefined) {
      const old = splitLatexDocument(original.latex), next = splitLatexDocument(result.updatedLatex);
      if (old.preamble !== next.preamble || old.trailer !== next.trailer || old.hasDocumentEnv !== next.hasDocumentEnv ||
          !validateTailoredLatex(old.body,next.body,'preserve').ok)
        throw new Error('These edits would break the LaTeX layout. The original is unchanged.');
    }
    return result;
  }
  return {changes, apply};
}

export type Versions<T> = { past: T[]; future: T[] };
export function checkpoint<T>(versions: Versions<T>, current: T): Versions<T> {
  return {past:[...versions.past.slice(-19),current], future:[]};
}
export function stepVersion<T>(versions: Versions<T>, current: T, direction: 'undo'|'redo') {
  const undo = direction === 'undo';
  const source = undo ? versions.past : versions.future;
  if (!source.length) return;
  const target = source[source.length-1];
  const next = undo
    ? {past:source.slice(0,-1), future:[...versions.future,current]}
    : {past:[...versions.past,current], future:source.slice(0,-1)};
  return {target, next};
}
