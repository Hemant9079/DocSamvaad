'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowRight, BookOpen, Check, Copy, Download, ExternalLink, FileCode2,
  FileText, GraduationCap, History as HistoryIcon, Layers, ListChecks,
  Pencil, Plus, Search, StickyNote, Trash2, X,
} from 'lucide-react';
import { DEFAULT_RESUME_STYLE, normalizeResumeStyle, validateStructuredResume } from '@/lib/resume-document';
import type { ResumeStyle, StructuredResume } from '@/lib/resume-document';
import { downloadResumeDocx, downloadResumePdf } from '@/lib/resume-export';
import { safeFileSlug } from '@/lib/study';
import type { ChatSection, SavedItem } from '@/lib/study';
import { MarkdownAnswer } from './markdown';

type HistoryTurnSummary = {
  id: string;
  workspace: ChatSection;
  question: string;
  mode: string;
  createdAt: string;
};

type HistoryDeckSummary = {
  id: string;
  workspace: ChatSection;
  kind: string;
  title: string;
  count: number;
  createdAt: string;
};

type FilterTab = 'all' | 'resume' | 'note' | 'activity';

function downloadText(content: string, mime: string, filename: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function openInOverleaf(latex: string, filename = 'resume.tex') {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = 'https://www.overleaf.com/docs';
  form.target = '_blank';
  form.rel = 'noopener noreferrer';

  const snipInput = document.createElement('input');
  snipInput.type = 'hidden';
  snipInput.name = 'encoded_snip';
  snipInput.value = encodeURIComponent(latex);

  const nameInput = document.createElement('input');
  nameInput.type = 'hidden';
  nameInput.name = 'snip_name';
  nameInput.value = filename;

  form.append(snipInput, nameInput);
  document.body.appendChild(form);
  form.submit();
  form.remove();
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

export function HistoryPanel({
  onOpenWorkspace,
}: {
  onOpenWorkspace: (workspace: ChatSection, openStudy?: boolean) => void;
}) {
  const [items, setItems] = useState<SavedItem[]>([]);
  const [turns, setTurns] = useState<HistoryTurnSummary[]>([]);
  const [decks, setDecks] = useState<HistoryDeckSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<FilterTab>('all');
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Create new note state
  const [addingNote, setAddingNote] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Inline edit note state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  async function loadHistory() {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/history');
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not load your saved history.');
      }
      const data = await response.json() as {
        items: SavedItem[];
        turns: HistoryTurnSummary[];
        decks: HistoryDeckSummary[];
      };
      setItems(data.items ?? []);
      setTurns(data.turns ?? []);
      setDecks(data.decks ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your saved history.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadHistory();
  }, []);

  async function createNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingNote || !noteTitle.trim() || !noteContent.trim()) return;
    setSavingNote(true);
    setError('');
    try {
      const response = await fetch('/api/history', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'note',
          title: noteTitle.trim(),
          content: noteContent.trim(),
          metadata: { sourceWorkspace: 'personal' },
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not save note.');
      }
      const created = await response.json() as SavedItem;
      setItems((prev) => [created, ...prev]);
      setNoteTitle('');
      setNoteContent('');
      setAddingNote(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save note.');
    } finally {
      setSavingNote(false);
    }
  }

  async function saveEdit(item: SavedItem) {
    if (savingEdit || !editTitle.trim()) return;
    if (item.kind === 'note' && !editContent.trim()) return;
    setSavingEdit(true);
    setError('');
    try {
      const response = await fetch(`/api/history/${item.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          item.kind === 'note'
            ? { title: editTitle.trim(), content: editContent.trim() }
            : { title: editTitle.trim() },
        ),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not rename item.');
      }
      const updated = await response.json() as SavedItem;
      setItems((prev) => prev.map((existing) => (existing.id === item.id ? updated : existing)));
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename item.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function deleteItem(id: string) {
    setError('');
    try {
      const response = await fetch(`/api/history/${id}`, { method: 'DELETE' });
      if (!response.ok && response.status !== 204) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not delete item.');
      }
      setItems((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete item.');
    }
  }

  function copyContent(id: string, text: string) {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }).catch(() => {});
  }

  const normalizedQuery = query.trim().toLowerCase();
  const filteredItems = items.filter((item) => {
    if (filter === 'resume' && item.kind !== 'resume') return false;
    if (filter === 'note' && item.kind !== 'note') return false;
    if (filter === 'activity') return false;
    if (!normalizedQuery) return true;
    return item.title.toLowerCase().includes(normalizedQuery) || item.content.toLowerCase().includes(normalizedQuery);
  });

  const filteredTurns = turns.filter((turn) => (
    !normalizedQuery || turn.question.toLowerCase().includes(normalizedQuery)
  ));
  const filteredDecks = decks.filter((deck) => (
    !normalizedQuery || deck.title.toLowerCase().includes(normalizedQuery)
  ));

  const resumeCount = items.filter((item) => item.kind === 'resume').length;
  const noteCount = items.filter((item) => item.kind === 'note').length;

  return (
    <section className="card resume-card history-card" aria-labelledby="history-title">
      <div className="card-header history-header">
        <div className="section-title">
          <HistoryIcon size={17} />
          <h2 id="history-title">History</h2>
        </div>
        <button type="button" className="primary" onClick={() => setAddingNote((prev) => !prev)}>
          {addingNote ? <X size={15} /> : <Plus size={15} />}
          {addingNote ? 'Cancel' : 'New note'}
        </button>
      </div>

      <div className="resume-body history-body">
        {addingNote && (
          <form className="history-note-form" onSubmit={createNote}>
            <input
              type="text"
              placeholder="Note title (e.g. DBMS viva notes, Interview checklist)…"
              maxLength={140}
              required
              value={noteTitle}
              onChange={(event) => setNoteTitle(event.target.value)}
            />
            <textarea
              placeholder="Write anything you want saved across devices (supports Markdown)…"
              maxLength={80_000}
              required
              value={noteContent}
              onChange={(event) => setNoteContent(event.target.value)}
            />
            <div className="history-form-actions">
              <button type="submit" className="primary" disabled={savingNote || !noteTitle.trim() || !noteContent.trim()}>
                {savingNote ? 'Saving…' : 'Save note to account'}
              </button>
            </div>
          </form>
        )}

        <div className="history-toolbar">
          <div className="subtabs" role="tablist" aria-label="Filter saved history">
            <button type="button" role="tab" aria-selected={filter === 'all'} className={filter === 'all' ? 'subtab active' : 'subtab'} onClick={() => setFilter('all')}>
              All ({loading ? "…" : items.length + turns.length + decks.length})
            </button>
            <button type="button" role="tab" aria-selected={filter === 'resume'} className={filter === 'resume' ? 'subtab active' : 'subtab'} onClick={() => setFilter('resume')}>
              Saved CVs ({loading ? "…" : resumeCount})
            </button>
            <button type="button" role="tab" aria-selected={filter === 'note'} className={filter === 'note' ? 'subtab active' : 'subtab'} onClick={() => setFilter('note')}>
              Notes ({loading ? "…" : noteCount})
            </button>
            <button type="button" role="tab" aria-selected={filter === 'activity'} className={filter === 'activity' ? 'subtab active' : 'subtab'} onClick={() => setFilter('activity')}>
              Chat &amp; Study ({loading ? "…" : turns.length + decks.length})
            </button>
          </div>
          <div className="history-search">
            <Search size={15} />
            <input
              type="search"
              aria-label="Search saved history"
              placeholder="Search saved CVs, notes, questions…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>

        {error && <p role="alert" className="error">{error}</p>}

        {loading ? (
          <p role="status" className="privacy-hint">Loading your saved history…</p>
        ) : (<>
          {filter !== 'activity' && !filteredItems.length &&
            !(filter === 'all' && (filteredTurns.length || filteredDecks.length)) && (
            <div className="welcome study-empty">
              <div className="welcome-icon"><HistoryIcon size={24} /></div>
              <h3>{normalizedQuery ? 'No matching results' : 'Nothing saved here yet'}</h3>
              {normalizedQuery ? <p>Try another search term or clear your search.</p> : <p>Click <strong>Save to History</strong> on any tailored CV or bookmark any chat answer — or create a personal note above. Everything syncs with your account so you can access it from any device.</p>}
            </div>
          )}
          {filteredItems.length > 0 && (
            <div className="history-list">
              {filteredItems.map((item) => {
                const isExpanded = expandedId === item.id;
                const isEditing = editingId === item.id;
                const parsedResume = item.kind === 'resume' ? validateStructuredResume(item.metadata?.resumeData) : null;
                const itemStyle = normalizeResumeStyle(item.metadata?.style as Partial<ResumeStyle> | undefined);
                const beforePct = item.metadata?.matchBefore;
                const afterPct = item.metadata?.matchAfter;
                const addedKeywords = Array.isArray(item.metadata?.addedKeywords) ? item.metadata.addedKeywords : [];

                return (
                  <article key={item.id} className="history-item-card">
                    <div className="history-item-top">
                      <div className="history-item-title">
                        {item.kind === 'resume' ? <FileCode2 size={16} /> : <StickyNote size={16} />}
                        <div>
                          <h3>{item.title}</h3>
                          <small>
                            {item.kind === 'resume' ? 'Tailored CV' : (item.metadata?.sourceWorkspace ? `Saved note · ${item.metadata.sourceWorkspace}` : 'Saved note')}
                            {' · '}{formatDate(item.createdAt)}
                          </small>
                        </div>
                      </div>
                      <div className="history-item-badges">
                        {typeof beforePct === 'number' && typeof afterPct === 'number' && (
                          <span className="mode-pill generated">{beforePct}% → {afterPct}%</span>
                        )}
                        <button type="button" className="icon-button" aria-label={`Copy ${item.title}`} title="Copy" onClick={() => copyContent(item.id, item.content)}>
                          {copiedId === item.id ? <Check size={15} /> : <Copy size={15} />}
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={item.kind === 'note' ? `Edit ${item.title}` : `Rename ${item.title}`}
                          title={item.kind === 'note' ? 'Edit or rename note' : 'Rename CV'}
                          onClick={() => {
                            setEditingId(item.id);
                            setEditTitle(item.title);
                            setEditContent(item.content);
                          }}
                        >
                          <Pencil size={15} />
                        </button>
                        <button type="button" className="icon-button" aria-label={`Delete ${item.title}`} title="Delete" onClick={() => void deleteItem(item.id)}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    {addedKeywords.length > 0 && (
                      <p className="privacy-hint">Keywords added: <strong>{addedKeywords.join(', ')}</strong></p>
                    )}

                    {isEditing ? (
                      <div className="history-note-form">
                        <input
                          type="text"
                          value={editTitle}
                          maxLength={140}
                          aria-label="New name"
                          onChange={(event) => setEditTitle(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' && item.kind === 'resume') {
                              event.preventDefault();
                              void saveEdit(item);
                            }
                            if (event.key === 'Escape') setEditingId(null);
                          }}
                        />
                        {item.kind === 'note' && (
                          <textarea
                            value={editContent}
                            maxLength={80_000}
                            onChange={(event) => setEditContent(event.target.value)}
                          />
                        )}
                        <div className="history-form-actions">
                          <button type="button" className="sample inline-btn" onClick={() => setEditingId(null)}>Cancel</button>
                          <button
                            type="button"
                            className="primary"
                            disabled={savingEdit || !editTitle.trim() || (item.kind === 'note' && !editContent.trim())}
                            onClick={() => void saveEdit(item)}
                          >
                            {savingEdit ? 'Saving…' : item.kind === 'note' ? 'Save changes' : 'Rename'}
                          </button>
                        </div>
                      </div>
                    ) : item.kind === 'resume' ? (
                      <>
                        <div className="latex-export-actions">
                          {parsedResume && (
                            <>
                              <button type="button" className="primary" onClick={() => downloadResumePdf(parsedResume as StructuredResume, itemStyle ?? DEFAULT_RESUME_STYLE, `${safeFileSlug(item.title)}.pdf`)}>
                                <FileText size={14} /> PDF
                              </button>
                              <button type="button" className="sample inline-btn" onClick={() => downloadResumeDocx(parsedResume as StructuredResume, itemStyle ?? DEFAULT_RESUME_STYLE, `${safeFileSlug(item.title)}.docx`)}>
                                <Download size={14} /> DOCX
                              </button>
                            </>
                          )}
                          <button type="button" className="sample inline-btn" onClick={() => downloadText(item.content, 'application/x-tex;charset=utf-8', `${safeFileSlug(item.title)}.tex`)}>
                            <FileCode2 size={14} /> .tex
                          </button>
                          <button type="button" className="sample inline-btn" onClick={() => openInOverleaf(item.content, `${safeFileSlug(item.title)}.tex`)}>
                            Overleaf <ExternalLink size={14} />
                          </button>
                          <button type="button" className="link-button" onClick={() => setExpandedId(isExpanded ? null : item.id)}>
                            {isExpanded ? 'Hide .tex' : 'View .tex'}
                          </button>
                        </div>
                        {isExpanded && <pre className="code-block latex-code"><code>{item.content}</code></pre>}
                      </>
                    ) : (
                      <>
                        <div className={isExpanded ? 'history-note-content' : 'history-note-content clamped'}>
                          <MarkdownAnswer text={item.content} turnId={`hist-${item.id}`} maxCitations={0} />
                        </div>
                        <div className="latex-export-actions">
                          <button type="button" className="link-button" onClick={() => setExpandedId(isExpanded ? null : item.id)}>
                            {isExpanded ? 'Show less' : 'Read full note'}
                          </button>
                          <button type="button" className="sample inline-btn" onClick={() => downloadText(`# ${item.title}\n\n${item.content}\n`, 'text/markdown;charset=utf-8', `${safeFileSlug(item.title)}.md`)}>
                            <Download size={14} /> Download .md
                          </button>
                        </div>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          {(filter === 'activity' || (filter === 'all' && (filteredTurns.length > 0 || filteredDecks.length > 0))) && (
          <div className="history-activity-grid">
            <div className="history-item-card">
              <h3><BookOpen size={15} /> Recent chat questions ({filteredTurns.length})</h3>
              {filteredTurns.length === 0 ? (
                <p className="privacy-hint">No saved chat turns yet.</p>
              ) : (
                <div className="activity-list">
                  {filteredTurns.map((turn) => (
                    <button key={turn.id} type="button" className="activity-row" onClick={() => onOpenWorkspace(turn.workspace, false)}>
                      {turn.workspace === 'faq' ? <GraduationCap size={14} /> : <BookOpen size={14} />}
                      <span>
                        <strong>{turn.question}</strong>
                        <small>{turn.workspace === 'faq' ? 'Archived FAQ' : 'Notes chat'} · {turn.mode === 'generated' ? 'AI summary' : 'Excerpts'} · {formatDate(turn.createdAt)}</small>
                      </span>
                      <ArrowRight size={14} />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="history-item-card">
              <h3><Layers size={15} /> Saved flashcard &amp; quiz sets ({filteredDecks.length})</h3>
              {filteredDecks.length === 0 ? (
                <p className="privacy-hint">No study decks generated yet.</p>
              ) : (
                <div className="activity-list">
                  {filteredDecks.map((deck) => (
                    <button key={deck.id} type="button" className="activity-row" onClick={() => onOpenWorkspace(deck.workspace, true)}>
                      {deck.kind === 'quiz' ? <ListChecks size={14} /> : <Layers size={14} />}
                      <span>
                        <strong>{deck.title}</strong>
                        <small>{deck.workspace === 'faq' ? 'Archived FAQ' : 'Notes chat'} · {deck.count} {deck.kind === 'quiz' ? 'questions' : 'cards'} · {formatDate(deck.createdAt)}</small>
                      </span>
                      <ArrowRight size={14} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          )}
        </>)}
      </div>
    </section>
  );
}
