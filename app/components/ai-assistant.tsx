'use client';

import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { ArrowUp, Database, FileText, History as HistoryIcon, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import type { DiffLine } from '@/lib/latex';
import type { ResumeStyle, StructuredResume } from '@/lib/resume-document';

export type TailoredLatexResponse = {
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
  'Search my PDFs & History for project details',
  'Make spacing compact to fit 1 page',
  'Change accent to navy & download PDF',
];

type PanelProps = {
  icon?: typeof Sparkles;
  messages: AssistantChatMessage[];
  busy: boolean;
  undoCount: number;
  hasCv: boolean;
  ragEnabled: boolean;
  onToggleRag: () => void;
  onSend: (text: string) => void;
  onUndo: () => void;
  onClear: () => void;
};

export function AiAssistantPanel({
  icon: AssistantIcon = Sparkles,
  messages,
  busy,
  undoCount,
  hasCv,
  ragEnabled,
  onToggleRag,
  onSend,
  onUndo,
  onClear,
}: PanelProps) {
  const [draft, setDraft] = useState('');
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages.length, busy]);

  function submit() {
    const trimmed = draft.trim();
    if (!trimmed || busy) return;
    setDraft('');
    onSend(trimmed);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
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
            className={ragEnabled ? 'rag-toggle active' : 'rag-toggle'}
            aria-pressed={ragEnabled}
            title="Always search your uploaded PDFs & Saved History before editing"
            disabled={busy}
            onClick={onToggleRag}
          >
            <Database size={11} /> {ragEnabled ? 'Always use PDFs & history' : 'Use PDFs & history as needed'}
          </button>
          {undoCount > 0 && (
            <button
              type="button"
              className="assistant-icon-pill"
              title="Undo last AI edit"
              disabled={busy}
              onClick={onUndo}
            >
              <RotateCcw size={12} /> {undoCount}
            </button>
          )}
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

      <div className="assistant-thread" ref={threadRef} aria-live="polite">
        {messages.length === 0 ? (
          <div className="assistant-empty">
            <div className="assistant-empty-badge" aria-hidden="true">
              <AssistantIcon size={20} />
            </div>
            <h4>Edit your CV by chatting</h4>
            <p>
              Ask to <strong>add a project</strong>, <strong>bold metrics</strong>, tweak spacing or accent color, search your PDFs, or download PDF/DOCX.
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
              <p>{msg.text}</p>
              {msg.changes && msg.changes.length > 0 && (
                <ul className="assistant-changes">
                  {msg.changes.map((item, idx) => <li key={idx}>{item}</li>)}
                </ul>
              )}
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

      <div className="assistant-composer-wrap">
        <div className="assistant-composer">
          <textarea
            rows={2}
            maxLength={2500}
            aria-label="Ask AI Assistant"
            placeholder="e.g. Highlight metrics in my projects…"
            value={draft}
            disabled={busy}
            onKeyDown={handleKeyDown}
            onChange={(event) => setDraft(event.target.value)}
          />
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
        <span className="assistant-hint">Enter to send · Shift+Enter for new line</span>
      </div>
    </div>
  );
}
