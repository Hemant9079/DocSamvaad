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
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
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
          <Sparkles size={15} />
          <strong>AI Assistant</strong>
          <span className="count">{hasCv ? 'CV connected' : 'Workspace'}</span>
        </div>
        <div className="assistant-header-actions">
          <button
            type="button"
            className={ragEnabled ? 'rag-toggle active' : 'rag-toggle'}
            aria-pressed={ragEnabled}
            title="Always search your uploaded PDFs & Saved History (RAG) before editing"
            disabled={busy}
            onClick={onToggleRag}
          >
            <Database size={12} /> {ragEnabled ? 'RAG On' : 'RAG Auto'}
          </button>
          {undoCount > 0 && (
            <button
              type="button"
              className="link-button assistant-undo"
              title="Undo last AI edit"
              disabled={busy}
              onClick={onUndo}
            >
              <RotateCcw size={13} /> Undo ({undoCount})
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

      <div className="assistant-thread" aria-live="polite">
        {messages.length === 0 ? (
          <div className="assistant-empty">
            <p>
              Ask me to <strong>add a project</strong>, <strong>bold/highlight points</strong>, change font/color/spacing, rename, <strong>download PDF/DOCX/.tex</strong>, save to History, or switch pages.
            </p>
            <div className="assistant-chips">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={busy}
                  onClick={() => onSend(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={msg.role === 'user' ? 'assistant-msg user' : msg.error ? 'assistant-msg bot err' : 'assistant-msg bot'}>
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
          <div className="assistant-msg bot">
            <p>Working on your request…</p>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="assistant-composer">
        <textarea
          rows={2}
          maxLength={2500}
          aria-label="Ask AI Assistant"
          placeholder="Ask to edit, bold points, add a project, or download PDF…"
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
          <ArrowUp size={17} />
        </button>
      </div>
    </div>
  );
}
