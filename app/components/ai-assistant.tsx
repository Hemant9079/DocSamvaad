'use client';
import { ResumeFeedback } from './resume-feedback';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { ArrowUp, Database, FileText, HelpCircle, History as HistoryIcon, Sparkles, Trash2 } from 'lucide-react';
import { MarkdownAnswer } from './markdown';
import { AssistantHintsView } from './assistant-hints';
import type { DiffLine } from '@/lib/latex';
import type { ResumeStyle, StructuredResume } from '@/lib/resume-document';

export type TailoredLatexResponse = {
  skillFeedbackId?: string;
  latex: string;
  changesSummary: string[];
  mode: 'preserve' | 'template';
  preambleLocked: boolean;
  warnings: string[];
  diff: DiffLine[];
  resumeData?: StructuredResume;
  style?: ResumeStyle;
  readDirectlyFromPdf?: boolean;
  addedKeywords?: string[];
  afterPercent: number | null;
};

export type CvUndoSnapshot = {
  tailored: TailoredLatexResponse | null;
  style: ResumeStyle;
  cvFileName: string;
};

export type AssistantSourceItem = {
  kind: 'pdf' | 'history';
  label: string;
  excerpt: string;
  documentId?: string;
  page?: number;
};

export type AssistantChatMessage = {
  editOutcome?: 'discarded' | 'applied' | 'mixed';
  id: string;
  role: 'user' | 'assistant';
  text: string;
  changes?: string[];
  warnings?: string[];
  actions?: string[];
  sources?: AssistantSourceItem[];
  error?: boolean;
};

const QUICK_PROMPTS = [
  'Highlight key metrics in my projects',
  'Search my saved CVs for project details',
  'Make spacing compact to fit 1 page',
  'Change accent to navy & download PDF',
];

const LOCAL_COMPLETIONS = [
  'Highlight key points in my projects section',
  'Highlight technologies and metrics in my projects',
  'Highlight key points in my experience section',
  'Fit CV into single page',
  'Remove second certificate and fit into single page',
  'Make spacing compact to fit 1 page',
  'Change accent color to navy',
  'Change accent color to indigo',
  'Change accent color to black',
  'Change font size to 10pt',
  'Change font family to sans',
  'Change header alignment to center',
  'Rewrite my summary to be concise',
  'Add Python to skills',
  'Add Docker and Kubernetes to skills',
  'Search my saved CVs for ',
  'Add a new project to Projects: ',
  'Rename file to ',
  'Save CV to history',
  'Download PDF',
  'Download DOCX',
  'Download .tex',
  'Open in Overleaf',
];

function findLocalSuffix(draft: string, candidates: string[]): string {
  const clean = draft.trimStart();
  if (clean.length < 2 || clean.includes('\n')) return '';
  const lower = clean.toLowerCase();
  for (const item of candidates) {
    if (item.toLowerCase().startsWith(lower) && item.length > clean.length) {
      return item.slice(clean.length);
    }
  }
  return '';
}

export type AssistantCvContext = {
  sections: string[];
  entries: string[];
};

type PanelProps = {
  icon?: typeof Sparkles;
  messages: AssistantChatMessage[];
  busy: boolean;
  hasCv: boolean;
  ragEnabled: boolean;
  cvContext?: AssistantCvContext;
  onToggleRag: () => void;
  onSend: (text: string) => void;
  onClear: () => void;
};

export function AiAssistantPanel({
  icon: AssistantIcon = Sparkles,
  messages,
  busy,
  hasCv,
  ragEnabled,
  cvContext,
  onToggleRag,
  onSend,
  onClear,
}: PanelProps) {
  const [draft, setDraft] = useState('');
  const [aiSuggestion, setAiSuggestion] = useState('');
  const [dismissedFor, setDismissedFor] = useState('');
  const [caretAtEnd, setCaretAtEnd] = useState(true);
  const [scrolled, setScrolled] = useState(false);
  const [showHints, setShowHints] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const suggestCacheRef = useRef<Map<string, string>>(new Map());

  const localCandidates = useMemo(() => {
    const dynamic: string[] = [];
    for (const entry of cvContext?.entries ?? []) {
      const short = entry.trim().slice(0, 48);
      if (!short) continue;
      dynamic.push(`Highlight key points in ${short}`);
      dynamic.push(`Rewrite the first bullet in ${short}`);
      dynamic.push(`Remove ${short}`);
    }
    for (const sec of cvContext?.sections ?? []) {
      const short = sec.trim().slice(0, 40);
      if (!short) continue;
      dynamic.push(`Highlight key points in my ${short.toLowerCase()} section`);
    }
    return [...dynamic, ...LOCAL_COMPLETIONS];
  }, [cvContext]);

  const localSuffix = useMemo(() => findLocalSuffix(draft, localCandidates), [draft, localCandidates]);
  const rawSuffix = aiSuggestion || localSuffix;
  const activeSuffix = (!busy && caretAtEnd && !scrolled && !draft.includes('\n') && dismissedFor !== draft && rawSuffix)
    ? rawSuffix
    : '';

  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages.length, busy]);

  useEffect(() => {
    setAiSuggestion('');
    const trimmed = draft.trimStart();
    if (busy || !caretAtEnd || trimmed.length < 3 || draft.includes('\n') || /[.!?]$/.test(trimmed)) {
      return;
    }
    const cacheKey = `${trimmed.toLowerCase()}|${(cvContext?.entries ?? []).slice(0, 4).join(',')}`;
    const cached = suggestCacheRef.current.get(cacheKey);
    if (cached !== undefined) {
      setAiSuggestion(cached);
      return;
    }
    // Skip Gemini API call when a short local template already matched well unless user typed >= 5 chars.
    if (localSuffix && trimmed.length < 5) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/assistant/suggest', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            prefix: draft.slice(0, 240),
            sections: cvContext?.sections ?? [],
            entries: cvContext?.entries ?? [],
          }),
        });
        if (!res.ok) return;
        const data = await res.json() as { suggestion?: string };
        const next = typeof data.suggestion === 'string' ? data.suggestion : '';
        if (suggestCacheRef.current.size >= 30) {
          const oldest = suggestCacheRef.current.keys().next().value;
          if (oldest !== undefined) suggestCacheRef.current.delete(oldest);
        }
        suggestCacheRef.current.set(cacheKey, next);
        setAiSuggestion(next);
      } catch {
        // Ignore aborted or offline autocomplete lookups.
      }
    }, 480);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [draft, busy, caretAtEnd, cvContext, localSuffix]);

  function acceptSuggestion() {
    if (!activeSuffix) return;
    const next = draft + activeSuffix;
    setDraft(next);
    setAiSuggestion('');
    setDismissedFor('');
    setCaretAtEnd(true);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(next.length, next.length);
      }
    });
  }

  function submit() {
    const trimmed = draft.trim();
    if (!trimmed || busy) return;
    setDraft('');
    setAiSuggestion('');
    setDismissedFor('');
    onSend(trimmed);
  }

  function useHintPrompt(prompt: string) {
    setDraft(prompt);
    setAiSuggestion('');
    setDismissedFor('');
    setCaretAtEnd(true);
    setShowHints(false);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(prompt.length, prompt.length);
      }
    });
  }

  function syncCaret(el: HTMLTextAreaElement) {
    setCaretAtEnd(el.selectionStart === el.value.length && el.selectionEnd === el.value.length);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Tab' && !event.shiftKey && activeSuffix) {
      event.preventDefault();
      acceptSuggestion();
      return;
    }
    if (event.key === 'ArrowRight' && activeSuffix && event.currentTarget.selectionStart === draft.length && event.currentTarget.selectionEnd === draft.length) {
      event.preventDefault();
      acceptSuggestion();
      return;
    }
    if (event.key === 'Escape' && activeSuffix) {
      event.preventDefault();
      setDismissedFor(draft);
      setAiSuggestion('');
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <div className="assistant-panel docked">
      <div className="assistant-header">
        <div className="assistant-title">
          <span className="assistant-avatar" aria-hidden="true">
            <AssistantIcon size={13} />
          </span>
          <div className="assistant-title-meta">
            <strong>AI Agent</strong>
            <span className={hasCv ? 'assistant-status connected' : 'assistant-status'}>
              <i aria-hidden="true" />
              {hasCv ? 'CV synced' : 'Workspace'}
            </span>
          </div>
        </div>
        <div className="assistant-header-actions">
          <button
            type="button"
            className={showHints ? 'assistant-icon-pill active' : 'assistant-icon-pill'}
            aria-pressed={showHints}
            title="Prompt guide & recommended vocabulary for CV edits"
            onClick={() => setShowHints((prev) => !prev)}
          >
            <HelpCircle size={11} /> Hints
          </button>
          <button
            type="button"
            className={ragEnabled ? 'rag-toggle active' : 'rag-toggle'}
            aria-pressed={ragEnabled}
            title="Always search your saved CVs & resumes in History before editing (never Notes PDFs)"
            disabled={busy}
            onClick={onToggleRag}
          >
            <Database size={11} /> {ragEnabled ? 'Always use saved CVs' : 'Use saved CVs as needed'}
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              className="icon-button"
              title="Clear assistant chat"
              aria-label="Clear assistant chat"
              disabled={busy}
              onClick={onClear}
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>

      {showHints ? (
        <AssistantHintsView
          cvContext={cvContext}
          onUsePrompt={useHintPrompt}
          onClose={() => setShowHints(false)}
        />
      ) : (
      <div className="assistant-thread" ref={threadRef} aria-live="polite">
        {messages.length === 0 ? (
          <div className="assistant-empty">
            <div className="assistant-empty-badge" aria-hidden="true">
              <AssistantIcon size={20} />
            </div>
            <h4>Edit your CV by chatting</h4>
            <p>
              Ask to <strong>add a project</strong>, <strong>bold metrics</strong>, tweak spacing or accent color, pull from saved CVs, or download PDF/DOCX.
            </p>
            <div className="assistant-chips">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={busy}
                  onClick={() => onSend(prompt)}
                >
                  <AssistantIcon size={12} aria-hidden="true" />
                  <span>{prompt}</span>
                </button>
              ))}
              <button
                type="button"
                className="assistant-open-hints-btn"
                onClick={() => setShowHints(true)}
              >
                <HelpCircle size={12} aria-hidden="true" />
                <span>Browse prompt hints &amp; vocabulary</span>
              </button>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={
                msg.role === 'user'
                  ? 'assistant-msg user'
                  : msg.error
                    ? 'assistant-msg bot err'
                    : 'assistant-msg bot'
              }
            >
              {msg.role === 'assistant' && (
                <div className="assistant-msg-label">
                  <AssistantIcon size={11} aria-hidden="true" />
                  <span>Agent</span>
                </div>
              )}
              {msg.role === 'assistant' ? (
                <MarkdownAnswer
                  text={msg.text.replace(/([:.])\s+-\s+(?=\*\*|[A-Z])/g, '$1\n- ').replace(/\s+-\s+(?=\*\*[^*]+:\*\*)/g, '\n- ')}
                  turnId={msg.id}
                  maxCitations={0}
                />
              ) : (
                <p>{msg.text}</p>
              )}
              {msg.changes && msg.changes.length > 0 && (
                <ul className="assistant-changes">
                  {msg.changes.map((item, idx) => <li key={idx}>{item}</li>)}
                </ul>
              )}
              {msg.editOutcome && <ResumeFeedback kind="edit" context={msg.editOutcome} id={msg.id} />}
              {msg.actions && msg.actions.length > 0 && (
                <div className="assistant-action-pills">
                  {msg.actions.map((act, idx) => <span key={idx}>{act}</span>)}
                </div>
              )}
              {msg.sources && msg.sources.length > 0 && (
                <div className="assistant-sources">
                  {msg.sources.map((src, idx) => (
                    <details key={idx} className="assistant-source-chip">
                      <summary>
                        {src.kind === 'pdf' ? <FileText size={11} /> : <HistoryIcon size={11} />}
                        <span>{src.label}</span>
                      </summary>
                      <p>{src.excerpt}</p>
                    </details>
                  ))}
                </div>
              )}
              {msg.warnings && msg.warnings.map((warn, idx) => (
                <small key={idx} className="assistant-warn">{warn}</small>
              ))}
            </div>
          ))
        )}
        {busy && (
          <div className="assistant-msg bot typing" role="status" aria-label="Agent is working">
            <div className="assistant-msg-label">
              <AssistantIcon size={11} aria-hidden="true" />
              <span>Agent</span>
            </div>
            <div className="typing-dots" aria-hidden="true">
              <span /><span /><span />
              <small>Updating CV…</small>
            </div>
          </div>
        )}
      </div>
      )}

      <div className="assistant-composer-wrap">
        <div className="assistant-composer">
          <div className="assistant-input-stack">
            {activeSuffix && (
              <div className="assistant-ghost" aria-hidden="true">
                <span className="ghost-prefix">{draft}</span>
                <span className="ghost-suffix">{activeSuffix}</span>
              </div>
            )}
            <textarea
              ref={textareaRef}
              rows={2}
              maxLength={2500}
              aria-label="Ask AI Assistant"
              placeholder="e.g. Highlight metrics in my projects…"
              value={draft}
              disabled={busy}
              onKeyDown={handleKeyDown}
              onSelect={(event) => syncCaret(event.currentTarget)}
              onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 2)}
              onChange={(event) => {
                setDraft(event.target.value);
                setDismissedFor('');
                syncCaret(event.currentTarget);
              }}
            />
          </div>
          <button
            type="button"
            className="send"
            aria-label="Send to AI Assistant"
            disabled={busy || !draft.trim()}
            onClick={submit}
          >
            <ArrowUp size={16} />
          </button>
        </div>
        <span className="assistant-hint">
          {activeSuffix ? (
            <>
              <button type="button" className="assistant-tab-accept" onClick={acceptSuggestion}>
                Tab ↹
              </button>
              {' '}to accept suggestion · Esc to dismiss · Enter to send
            </>
          ) : (
            'Enter to send · Tab to autocomplete · Shift+Enter for new line'
          )}
        </span>
      </div>
    </div>
  );
}
