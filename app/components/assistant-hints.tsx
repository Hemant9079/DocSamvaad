'use client';

import { useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Search, ShieldAlert, Sparkles } from 'lucide-react';
import type { AssistantCvContext } from './ai-assistant';

type HintCategory = {
  id: string;
  title: string;
  vocab: string[];
  prompts: string[];
  note?: string;
};

const HINT_CATEGORIES: HintCategory[] = [
  {
    id: 'highlight',
    title: 'Highlight & Bold',
    vocab: ['highlight', 'bold', 'emphasize', 'key points', 'metrics'],
    prompts: [
      'Highlight key points in my projects section',
      'Highlight key technologies and metrics in my experience',
      'Bold "React" and "Docker" in my first project',
    ],
  },
  {
    id: 'bullets',
    title: 'Bullets & Content',
    vocab: ['rewrite', 'polish', 'shorten', 'add point', 'remove bullet', 'first / 2nd / last'],
    prompts: [
      'Rewrite the first bullet in my first project',
      'Add one bullet to my third project about building an AI agent',
      'Remove the second bullet from my training section',
      'Rewrite my summary to be concise',
    ],
    note: 'Mention the exact ordinal (1st, second, third, last) or entry title so the right line is updated.',
  },
  {
    id: 'skills',
    title: 'Skills & Categories',
    vocab: ['add skill', 'remove skill', 'category', 'row', 'rename category'],
    prompts: [
      'Add Python and Docker to my skills',
      'Add a new Cloud category in skills: AWS, Terraform',
      'Remove SQL from skills',
      'Remove database part from skills section',
      'Rename Markup/Styling to Frontend',
    ],
    note: 'Use "category" or "row" (e.g. Databases, Tools) to remove or rename an entire skill line.',
  },
  {
    id: 'entries',
    title: 'Entries, Dates & Sections',
    vocab: ['update date', 'add project', 'delete', 'remove section', 'rename section', 'reorder', 'swap'],
    prompts: [
      'In my third project update date to Dec 2026 - Jan 2027',
      'Change order of projects to 2,1,3',
      'Swap first and third project',
      'Remove second certificate and fit into single page',
      'Rename Training section to Internship',
      'Remove Training section',
      'Change my graduation year from 2025 to 2026',
    ],
  },
  {
    id: 'contact',
    title: 'Header, Name & Links',
    vocab: ['change name', 'update email', 'mobile / phone', 'hide phone', 'GitHub link'],
    prompts: [
      'Change my name to Full Name',
      'Update my email to name@example.com',
      'Hide my phone number',
      'Update GitHub link of my first project to https://github.com/user/repo',
    ],
    note: 'Always paste the exact email, phone, or URL — the assistant will not guess or invent links.',
  },
  {
    id: 'style',
    title: 'Style, Layout & Export',
    vocab: ['accent color', 'font sans / serif', '9pt / 10pt / 11pt', 'compact', 'one page', 'rename', 'save', 'download', 'Overleaf'],
    prompts: [
      'Make spacing compact to fit 1 page',
      'Change accent color to navy',
      'Change font family to sans and font size to 10pt',
      'Change header alignment to center',
      'Rename file to Frontend-Developer-CV',
      'Save CV to history',
      'Download PDF',
      'Open in Overleaf',
    ],
  },
  {
    id: 'rag',
    title: 'Saved CVs (RAG)',
    vocab: ['saved CVs', 'history', 'compare', 'list skills'],
    prompts: [
      'List all my current skills as a table',
      'Search my saved CVs for cloud project details',
      'Add Docker from my saved CVs to skills',
    ],
    note: 'Searches only your saved CVs & resumes in History — never Notes PDFs.',
  },
];

const VOCAB_CHEAT_SHEET: Array<{ goal: string; use: string }> = [
  { goal: 'Emphasize text', use: 'highlight, bold, emphasize, key points' },
  { goal: 'Add something', use: 'add, insert, include, append + point / skill / project' },
  { goal: 'Edit or improve', use: 'change, update, rewrite, polish, shorten, rename' },
  { goal: 'Replace exact text', use: 'replace "old" with "new" in [section]' },
  { goal: 'Delete or hide', use: 'remove, delete, drop, hide + bullet / row / section' },
  { goal: 'Change order', use: 'reorder, swap, reverse, order 2,1,3' },
  { goal: 'Pick a target', use: 'first, 2nd, third, last, or exact title' },
  { goal: 'Dates', use: 'Dec 2026 - Jan 2027 (normalized cleanly)' },
  { goal: 'Layout & files', use: 'compact, 1 page, navy/indigo, save, download PDF/DOCX/.tex' },
];

type Props = {
  cvContext?: AssistantCvContext;
  onUsePrompt: (prompt: string) => void;
  onClose: () => void;
};

export function AssistantHintsView({ cvContext, onUsePrompt, onClose }: Props) {
  const [query, setQuery] = useState('');

  const filteredCategories = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return HINT_CATEGORIES;
    return HINT_CATEGORIES.map((cat) => {
      const catMatch = cat.title.toLowerCase().includes(q)
        || cat.vocab.some((v) => v.toLowerCase().includes(q))
        || (cat.note?.toLowerCase().includes(q) ?? false);
      const prompts = catMatch ? cat.prompts : cat.prompts.filter((p) => p.toLowerCase().includes(q));
      if (!catMatch && !prompts.length) return null;
      return { ...cat, prompts };
    }).filter((c): c is HintCategory => Boolean(c));
  }, [query]);

  const filteredVocab = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return VOCAB_CHEAT_SHEET;
    return VOCAB_CHEAT_SHEET.filter(
      (row) => row.goal.toLowerCase().includes(q) || row.use.toLowerCase().includes(q),
    );
  }, [query]);

  const sections = cvContext?.sections.slice(0, 8) ?? [];
  const entries = cvContext?.entries.slice(0, 10) ?? [];

  return (
    <div className="assistant-hints-view" role="region" aria-label="AI Assistant Prompt Guide">
      <div className="assistant-hints-top">
        <button type="button" className="assistant-hints-back" onClick={onClose}>
          <ArrowLeft size={13} /> Back to chat
        </button>
        <div className="assistant-hints-search">
          <Search size={12} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter edits or keywords (e.g. remove, date, bold)…"
            aria-label="Filter prompt hints"
          />
        </div>
      </div>

      <div className="assistant-hints-intro">
        <strong>Prompt &amp; Vocabulary Guide</strong>
        <p>
          Click any example below to load it into the chat bar so you can adjust details before sending. Minor typos are OK, and <strong>Tab</strong> autocompletes commands.
        </p>
      </div>

      {(sections.length > 0 || entries.length > 0) && !query.trim() && (
        <div className="assistant-hints-card">
          <h5>Detected in your current CV</h5>
          {sections.length > 0 && (
            <div className="assistant-hints-row">
              <span className="assistant-hints-label">Sections:</span>
              <div className="assistant-hints-pills">
                {sections.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onUsePrompt(`Highlight key points in my ${sec.toLowerCase()} section`)}
                    title={`Insert highlight prompt for ${sec}`}
                  >
                    {sec}
                  </button>
                ))}
              </div>
            </div>
          )}
          {entries.length > 0 && (
            <div className="assistant-hints-row">
              <span className="assistant-hints-label">Entries:</span>
              <div className="assistant-hints-pills">
                {entries.map((entry) => (
                  <button
                    key={entry}
                    type="button"
                    onClick={() => onUsePrompt(`Rewrite the first bullet in ${entry}`)}
                    title={`Insert edit prompt for ${entry}`}
                  >
                    {entry}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {filteredVocab.length > 0 && (
        <div className="assistant-hints-card">
          <h5>Best vocabulary to use</h5>
          <div className="md-table-wrap assistant-hints-table-wrap">
            <table className="md-table">
              <thead>
                <tr>
                  <th>What you want</th>
                  <th>Words that work best</th>
                </tr>
              </thead>
              <tbody>
                {filteredVocab.map((row) => (
                  <tr key={row.goal}>
                    <td>{row.goal}</td>
                    <td>{row.use}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {filteredCategories.map((cat) => (
        <div key={cat.id} className="assistant-hints-card">
          <h5>{cat.title}</h5>
          <div className="assistant-hints-vocab">
            {cat.vocab.map((word) => (
              <span key={word}>{word}</span>
            ))}
          </div>
          <div className="assistant-hints-prompts">
            {cat.prompts.map((prompt) => (
              <button key={prompt} type="button" onClick={() => onUsePrompt(prompt)}>
                <Sparkles size={11} aria-hidden="true" />
                <span>{prompt}</span>
              </button>
            ))}
          </div>
          {cat.note && <p className="assistant-hints-note">{cat.note}</p>}
        </div>
      ))}

      {!filteredCategories.length && !filteredVocab.length && (
        <p className="assistant-hints-empty">
          No hints matched “{query}”. Try words like <strong>remove</strong>, <strong>skill</strong>, <strong>date</strong>, <strong>bold</strong>, or <strong>PDF</strong>.
        </p>
      )}

      <div className="assistant-hints-tips">
        <div className="assistant-hints-tip ok">
          <CheckCircle2 size={13} aria-hidden="true" />
          <span>
            <strong>Do:</strong> State exact numbers, URLs, emails, or new skills — and review the before/after Change Review dialog before accepting.
          </span>
        </div>
        <div className="assistant-hints-tip guard">
          <ShieldAlert size={13} aria-hidden="true" />
          <span>
            <strong>Avoid:</strong> Asking the agent to invent metrics/experience, writing negated requests (“don&apos;t change…”), or deleting the last remaining section.
          </span>
        </div>
      </div>
    </div>
  );
}
