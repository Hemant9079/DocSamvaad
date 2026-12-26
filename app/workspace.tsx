'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DragEvent, FormEvent, KeyboardEvent } from 'react';
import { createAuthClient } from 'better-auth/react';
import {
  Undo2, Redo2, ArrowRight, ArrowUp, Bookmark, BookOpen, BriefcaseBusiness, Check, CircleHelp,
  Copy, Download, Eye, FileCode2, FileText, History as HistoryIcon, Layers, LibraryBig, LogOut, Pencil, Plus,
  Quote, RefreshCw, Trash2, X,
} from 'lucide-react';
import { checkpoint, planReview, stepVersion } from '@/lib/resume-review';
import type { Versions } from '@/lib/resume-review';
import { useChangeReview } from './components/change-review';
import { useCvVersions } from './components/cv-versions';
import { buildLineDiff, latexToPlainText } from '@/lib/latex';
import { DEFAULT_RESUME_STYLE, renderResumeLatex, structuredResumeToPlainText } from '@/lib/resume-document';
import type { ResumeStyle, StructuredResume } from '@/lib/resume-document';
import { downloadResumeDocx, downloadResumePdf } from '@/lib/resume-export';
import { parseWorkspaceLocation, sectionPath } from '@/lib/routes';
import { compareResume, MAX_PDF_BYTES, safeFileSlug } from '@/lib/study';
import type { Answer, Citation, OcrReport, SavedDocument, SavedTurn, StudyDeck } from '@/lib/study';
import type { AssistantChatMessage, AssistantSourceItem, CvUndoSnapshot, TailoredLatexResponse } from './components/ai-assistant';
import { CvEditorPanel } from './components/cv-editor-panel';
import { HistoryPanel } from './components/history-panel';
import { MarkdownAnswer } from './components/markdown';
import { OrbitalLoader } from './components/orbital-loader';
import { PdfPreview } from './components/pdf-preview';
import type { PreviewTarget } from './components/pdf-preview';
import { ResumePanel } from './components/resume-panel';
import { ThemeToggle } from './components/theme-toggle';
import { StudyPanel } from './components/study-panel';

const authClient = createAuthClient();

const sections = {
  notes: {
    label: 'Notes chat', icon: BookOpen, title: 'Talk to your notes.',
    description: 'Ask follow-up questions about your PDFs, generate flashcards, and preview cited pages.',
    upload: 'Add notes PDF', empty: 'Add a PDF to ask your first question.',
    sample: 'sample-notes',
    questions: ['How does spaced repetition work?', 'What is active recall?', 'How do I practise interleaving?'],
  },
  resume: {
    label: 'Resume matcher', icon: BriefcaseBusiness, title: 'See how your resume fits.',
    description: 'Compare skills offline, tailor missing keywords, and export PDF, DOCX, or LaTeX.',
  },
  editor: {
    label: 'CV Editor', icon: FileCode2, title: 'Overleaf-style CV Editor.',
    description: 'Upload any old CV PDF or paste LaTeX — edit code directly or ask the AI Agent, with instant Recompile & export.',
  },
  history: {
    label: 'History', icon: HistoryIcon, title: 'Your saved library.',
    description: 'Access saved CVs, notes, bookmarked answers, and study decks from any device.',
  },
} as const;

type ActiveChatSection = 'notes';
type Section = keyof typeof sections;
type SubTab = 'chat' | 'study';
type Turn = {
  id: string;
  question: string;
  answer?: Answer;
  streamingText?: string;
  streamingCitations?: Citation[];
  rewrittenQuery?: string;
};
type ChatState = Record<ActiveChatSection, {
  documents: SavedDocument[];
  turns: Turn[];
  decks: StudyDeck[];
  selectedDocIds: string[];
  question: string;
}>;

const initialChats: ChatState = {
  notes: { documents: [], turns: [], decks: [], selectedDocIds: [], question: '' },
};

const DRAFT_JD_KEY = 'docsamvaad:jd-draft';
const TEX_SOURCE_KEY = 'docsamvaad:resume-tex';
const TEX_NAME_KEY = 'docsamvaad:resume-tex-name';
const STYLE_KEY = 'docsamvaad:resume-style';

function readLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors.
  }
}

function downloadTexFile(latex: string, filename = 'tailored-resume.tex') {
  const blob = new Blob([latex], { type: 'application/x-tex;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function openLatexInOverleaf(latex: string, filename = 'resume.tex') {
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

function workspaceUrl(section: ActiveChatSection) {
  return '/api/workspace?workspace=' + section;
}

function formatOcrNotice(ocr?: OcrReport): string | undefined {
  if (!ocr) return undefined;
  const parts: string[] = [];
  if (ocr.ocrPages.length) {
    parts.push(`OCR read ${ocr.ocrPages.length} scanned page${ocr.ocrPages.length === 1 ? '' : 's'} (p. ${ocr.ocrPages.join(', ')}).`);
  }
  if (ocr.skippedPages.length) {
    const reason = ocr.ocrUnavailable ? 'OCR is currently unavailable' : 'no text was detected';
    parts.push(`Skipped page${ocr.skippedPages.length === 1 ? '' : 's'} ${ocr.skippedPages.join(', ')} (${reason}).`);
  }
  return parts.length ? parts.join(' ') : undefined;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  if (response.ok && response.status === 204) return undefined as T;
  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(result.error ?? 'Could not complete the request.');
  }
  return response.json() as Promise<T>;
}

function exportConversationMarkdown(sectionLabel: string, turns: Turn[]) {
  const lines = [`# DocSamvaad — ${sectionLabel}`, ''];
  for (const turn of turns) {
    lines.push(`## Q: ${turn.question}`, '');
    if (turn.answer) {
      lines.push(turn.answer.text, '');
      if (turn.answer.citations.length) {
        lines.push('**Sources:**');
        turn.answer.citations.forEach((c, idx) => {
          lines.push(`${idx + 1}. *${c.document}* (Page ${c.page}) — "${c.excerpt.slice(0, 260)}${c.excerpt.length > 260 ? '…' : ''}"`);
        });
        lines.push('');
      }
    }
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `docsamvaad-${sectionLabel.toLowerCase().replace(/\s+/g, '-')}.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function Workspace({
  name,
  email,
  initialSection = 'notes',
  initialSubTab = 'chat',
}: {
  name: string;
  email: string;
  initialSection?: Section;
  initialSubTab?: SubTab;
}) {
  const [section, setSection] = useState<Section>(initialSection);
  const [subTab, setSubTab] = useState<SubTab>(initialSubTab);

  const navigateTo = useCallback((nextSection: Section, nextSubTab: SubTab = 'chat', replace = false) => {
    setShowSources(false);
    setSection(nextSection);
    setSubTab(nextSubTab);
    if (typeof window === 'undefined') return;
    const targetUrl = sectionPath(nextSection, nextSubTab);
    const currentUrl = window.location.pathname + window.location.search;
    if (currentUrl !== targetUrl) {
      if (replace) window.history.replaceState({ section: nextSection, subTab: nextSubTab }, '', targetUrl);
      else window.history.pushState({ section: nextSection, subTab: nextSubTab }, '', targetUrl);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname === '/') {
      const targetUrl = sectionPath(initialSection, initialSubTab);
      window.history.replaceState({ section: initialSection, subTab: initialSubTab }, '', targetUrl);
    }
    const onPopState = () => {
      const parsed = parseWorkspaceLocation(window.location.pathname, window.location.search);
      setShowSources(false);
      setSection(parsed.section);
      setSubTab(parsed.subTab);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [initialSection, initialSubTab]);
  const [chats, setChats] = useState(initialChats);
  const [busy, setBusy] = useState<ActiveChatSection | null>(null);
  const [loading, setLoading] = useState<Section | null>(null);
  const [reindexingId, setReindexingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Section, string>>>({});
  const [notices, setNotices] = useState<Partial<Record<Section, string>>>({});
  const [resume, setResume] = useState('');
  const [resumeName, setResumeName] = useState('');
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [signOutError, setSignOutError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedTurnId, setSavedTurnId] = useState<string | null>(null);
  const [renamingDocId, setRenamingDocId] = useState<string | null>(null);
  const [renameDocValue, setRenameDocValue] = useState('');
  const threadRef = useRef<HTMLDivElement>(null);
  const [collapseSources, setCollapseSources] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const pdfInput = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const {requestReview, dialog} = useChangeReview();
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Shared CV editor & AI Assistant state (persists across tabs)
  const [description, setDescription] = useState('');
  const [texSource, setTexSource] = useState('');
  const [texName, setTexName] = useState('');
  const [cvStyle, setCvStyle] = useState<ResumeStyle>(DEFAULT_RESUME_STYLE);
  const [tailored, setTailored] = useState<TailoredLatexResponse | null>(null);
  const [cvFileName, setCvFileName] = useState('tailored-resume');
  const [savedHistory, setSavedHistory] = useState(false);
  const [resumeEdited, setResumeEdited] = useState(false);
  const [versions, setVersions] = useState<Versions<CvUndoSnapshot>>({past:[], future:[]});
  const versionRef = useRef(0);
  useLayoutEffect(() => {
    versionRef.current++;
  }, [resume, resumeName, texSource, tailored, cvStyle, cvFileName, description]);
  useEffect(() => {
    setVersions({past:[], future:[]});
  }, [resume, resumeName, texSource, texName]);
  const [assistantMessages, setAssistantMessages] = useState<AssistantChatMessage[]>([]);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [ragEnabled, setRagEnabled] = useState(false);
  const cvDraftsHydrated = useRef(false);

  const initials = (name.trim() || email).split(/\s+/).slice(0, 2)
    .map(part => Array.from(part)[0]).join('').toUpperCase();
  const activeChat = section === 'resume' || section === 'editor' || section === 'history' ? null : chats[section];
  useLayoutEffect(() => {
    const input = composerRef.current;
    if (!input || CSS.supports('field-sizing', 'content')) return;
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }, [activeChat?.question, subTab, showSources]);
  const chatMode = section === 'resume' || section === 'editor' || section === 'history' ? null : sections[section];
  const turnCount = activeChat?.turns.length ?? 0;

  useEffect(() => {
    if (cvDraftsHydrated.current) return;
    cvDraftsHydrated.current = true;
    const savedJd = readLocalJson<string>(DRAFT_JD_KEY, '');
    if (savedJd) setDescription(savedJd);
    const savedTex = readLocalJson<string>(TEX_SOURCE_KEY, '');
    const savedTexName = readLocalJson<string>(TEX_NAME_KEY, '');
    if (savedTex) {
      setTexSource(savedTex);
      setTexName(savedTexName || 'resume.tex');
    }
    const savedStyle = readLocalJson<Partial<ResumeStyle> | null>(STYLE_KEY, null);
    if (savedStyle) setCvStyle({ ...DEFAULT_RESUME_STYLE, ...savedStyle });
  }, []);

  useEffect(() => {
    if (cvDraftsHydrated.current) writeLocalJson(DRAFT_JD_KEY, description);
  }, [description]);

  useEffect(() => {
    if (!cvDraftsHydrated.current) return;
    writeLocalJson(TEX_SOURCE_KEY, texSource);
    writeLocalJson(TEX_NAME_KEY, texName);
  }, [texSource, texName]);

  useEffect(() => {
    if (cvDraftsHydrated.current) writeLocalJson(STYLE_KEY, cvStyle);
  }, [cvStyle]);

  useEffect(() => {
    setResumeEdited(false);
  }, [resumeName]);

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (section !== 'resume' && section !== 'editor' && section !== 'history' && subTab === 'chat') {
          event.preventDefault();
          composerRef.current?.focus();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [section, subTab]);

  useEffect(() => {
    const controller = new AbortController();
    function read(key: ActiveChatSection) {
      return requestJson<{ documents: SavedDocument[]; turns: SavedTurn[]; decks?: StudyDeck[] }>(
        workspaceUrl(key), { signal: controller.signal },
      );
    }
    const storedResume = requestJson<{ name: string; text: string } | null>('/api/resume', { signal: controller.signal });
    Promise.all([read('notes'), storedResume]).then(([notes, saved]) => {
      if (controller.signal.aborted) return;
      setChats({
        notes: { documents: notes.documents, turns: notes.turns, decks: notes.decks ?? [], selectedDocIds: [], question: '' },
      });
      if (saved) {
        setResume(saved.text);
        setResumeName(saved.name);
      }
      setReady(true);
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setLoadError(error.message);
    });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    const el = threadRef.current;
    if (!el || !turnCount) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [turnCount]);

  function updateChat(key: ActiveChatSection, update: (previous: ChatState[ActiveChatSection]) => ChatState[ActiveChatSection]) {
    setChats((previous) => ({ ...previous, [key]: update(previous[key]) }));
  }

  function setError(key: Section, error?: string) {
    setErrors((previous) => ({ ...previous, [key]: error }));
  }

  function setNotice(key: Section, notice?: string) {
    setNotices((previous) => ({ ...previous, [key]: notice }));
  }

  const handleResumeChange = useCallback((value: string) => {
    setResume(value);
  }, []);

  async function upload(file: File | undefined, target: Section, sample = false) {
    if ((!file && !sample) || loading) return;
    setLoading(target);
    setError(target);
    setNotice(target);
    try {
      if (file && file.size > MAX_PDF_BYTES) throw new Error('Choose a PDF up to 4 MB.');
      const data = new FormData();
      data.set('workspace', target);
      if (file) data.set('pdf', file);
      if (sample) data.set('sample', 'true');
      const options = { method: 'POST', body: data };
      if (target === 'resume') {
        const saved = await requestJson<{ name: string; text: string; ocr?: OcrReport }>('/api/pdf', options);
        setResume(saved.text);
        setResumeName(saved.name);
        setNotice('resume', formatOcrNotice(saved.ocr));
      } else if (target !== 'history' && target !== 'editor') {
        const document = await requestJson<SavedDocument & { ocr?: OcrReport }>('/api/pdf', options);
        const ocrNotice = formatOcrNotice(document.ocr);
        const { ocr: _ocr, ...savedDoc } = document;
        updateChat(target, (chat) => ({ ...chat, documents: [...chat.documents, savedDoc] }));
        setNotice(target, ocrNotice);
      }
    } catch (error) {
      setError(target, error instanceof Error ? error.message : 'Could not read your PDF.');
    } finally {
      setLoading(null);
    }
  }

  async function reindex(target: ActiveChatSection, doc: SavedDocument) {
    if (reindexingId || loading) return;
    setReindexingId(doc.id);
    setError(target);
    setNotice(target);
    try {
      const result = await requestJson<{ document: SavedDocument; ocr?: OcrReport }>(`/api/document/${doc.id}/reindex`, { method: 'POST' });
      updateChat(target, (chat) => ({
        ...chat,
        documents: chat.documents.map((existing) => existing.id === doc.id ? result.document : existing),
      }));
      const ocrNotice = formatOcrNotice(result.ocr);
      setNotice(target, ocrNotice ? `Re-indexed "${doc.name}". ${ocrNotice}` : `Re-indexed "${doc.name}" with the current model.`);
    } catch (error) {
      setError(target, error instanceof Error ? error.message : 'Could not re-index document.');
    } finally {
      setReindexingId(null);
    }
  }

  async function ask(target: ActiveChatSection, question: string) {
    const value = question.trim();
    const chatState = chats[target];
    if (!value || !chatState.documents.length || busy) return;
    const pendingId = crypto.randomUUID();
    const selectedIds = chatState.selectedDocIds.length ? chatState.selectedDocIds : undefined;
    setError(target);
    setBusy(target);
    updateChat(target, (chat) => ({
      ...chat,
      question: '',
      turns: [...chat.turns, { id: pendingId, question: value, streamingText: '' }],
    }));

    try {
      const response = await fetch(workspaceUrl(target), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: value, documentIds: selectedIds, stream: true }),
      });
      if (!response.ok || !response.body) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not save the answer.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let completed = false;
      try {
        while (true) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          buffer += decoder.decode(chunk, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.trim()) continue;
            const event = JSON.parse(line) as
              | { type: 'meta'; citations: Citation[]; rewrittenQuery?: string }
              | { type: 'delta'; text: string }
              | { type: 'done'; turn: SavedTurn }
              | { type: 'error'; error: string };
            if (event.type === 'meta') {
              updateChat(target, (chat) => ({
                ...chat,
                turns: chat.turns.map((existing) => existing.id === pendingId
                  ? { ...existing, streamingCitations: event.citations, rewrittenQuery: event.rewrittenQuery }
                  : existing),
              }));
            } else if (event.type === 'delta') {
              updateChat(target, (chat) => ({
                ...chat,
                turns: chat.turns.map((existing) => existing.id === pendingId
                  ? { ...existing, streamingText: (existing.streamingText ?? '') + event.text }
                  : existing),
              }));
            } else if (event.type === 'done') {
              completed = true;
              updateChat(target, (chat) => ({
                ...chat,
                turns: chat.turns.map((existing) => existing.id === pendingId ? event.turn : existing),
              }));
            } else if (event.type === 'error') {
              throw new Error(event.error);
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
      if (!completed) throw new Error('Connection ended before the answer finished.');
    } catch (error) {
      setError(target, error instanceof Error ? error.message : 'Could not save the answer.');
      updateChat(target, (chat) => ({
        ...chat,
        question: chat.question || value,
        turns: chat.turns.filter(({ id }) => id !== pendingId),
      }));
    } finally {
      setBusy(null);
    }
  }

  async function clear(target: ActiveChatSection) {
    setError(target);
    setBusy(target);
    try {
      await requestJson<void>(workspaceUrl(target), { method: 'DELETE' });
      updateChat(target, (chat) => ({ ...chat, turns: [] }));
    } catch (error) {
      setError(target, error instanceof Error ? error.message : 'Could not clear the conversation.');
    } finally {
      setBusy(null);
    }
  }

  async function remove(target: ActiveChatSection, document: SavedDocument) {
    setError(target);
    setLoading(target);
    try {
      await requestJson<void>('/api/document/' + document.id, { method: 'DELETE' });
      updateChat(target, (chat) => ({
        ...chat,
        documents: chat.documents.filter(({ id }) => id !== document.id),
        selectedDocIds: chat.selectedDocIds.filter((id) => id !== document.id),
      }));
    } catch (error) {
      setError(target, error instanceof Error ? error.message : 'Could not remove the document.');
    } finally {
      setLoading(null);
    }
  }

  async function renameDocument(target: ActiveChatSection, docId: string) {
    const trimmed = renameDocValue.trim().slice(0, 250);
    if (!trimmed) return;
    setError(target);
    try {
      const updated = await requestJson<{ id: string; name: string }>(`/api/document/${docId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      updateChat(target, (chat) => ({
        ...chat,
        documents: chat.documents.map((doc) => (doc.id === docId ? { ...doc, name: updated.name } : doc)),
      }));
      setRenamingDocId(null);
    } catch (error) {
      setError(target, error instanceof Error ? error.message : 'Could not rename the document.');
    }
  }

  async function removeResume() {
    setError('resume');
    setLoading('resume');
    setNotice('resume');
    try {
      await requestJson<void>('/api/resume', { method: 'DELETE' });
      setResume('');
      setResumeName('');
    } catch (error) {
      setError('resume', error instanceof Error ? error.message : 'Could not remove the saved resume.');
    } finally {
      setLoading(null);
    }
  }

  async function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deleting) return;
    const password = String(new FormData(event.currentTarget).get('password'));
    setDeleting(true);
    setDeleteError('');
    try {
      const result = await authClient.deleteUser({ password });
      if (result.error || !result.data?.success) {
        setDeleteError(result.error?.message ?? 'Could not delete your account.');
        return;
      }
      window.location.replace('/');
    } catch {
      setDeleteError('Could not confirm deletion. Refresh to check your account status.');
    } finally {
      setDeleting(false);
    }
  }

  async function signOut() {
    setSignOutError('');
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error(result.error.message);
      window.location.assign('/');
    } catch {
      setSignOutError('Could not sign out. Try again.');
    }
  }

  function handleDrop(event: DragEvent<HTMLButtonElement>, target: ActiveChatSection) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void upload(file, target);
  }

  function toggleDocFilter(target: ActiveChatSection, id: string) {
    updateChat(target, (chat) => {
      const exists = chat.selectedDocIds.includes(id);
      return {
        ...chat,
        selectedDocIds: exists ? chat.selectedDocIds.filter((item) => item !== id) : [...chat.selectedDocIds, id],
      };
    });
  }

  function copyAnswer(id: string, text: string) {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }).catch(() => {});
  }

  async function saveTurnToHistory(target: ActiveChatSection, id: string, question: string, answer: Answer) {
    setError(target);
    try {
      const citationLines = answer.citations.length
        ? '\n\n**Sources:**\n' + answer.citations.map((c, idx) => `${idx + 1}. *${c.document}* (Page ${c.page})`).join('\n')
        : '';
      const response = await fetch('/api/history', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'note',
          title: question.slice(0, 120),
          content: answer.text + citationLines,
          metadata: { sourceWorkspace: 'Notes chat' },
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not save answer to History.');
      }
      setSavedTurnId(id);
      setTimeout(() => setSavedTurnId((prev) => (prev === id ? null : prev)), 2500);
    } catch (err) {
      setError(target, err instanceof Error ? err.message : 'Could not save answer to History.');
    }
  }

  const archive = useCvVersions({tailored,style:cvStyle,cvFileName}, cv => {
    saveVersion();
    const text = cv.data ? structuredResumeToPlainText(cv.data) : latexToPlainText(cv.latex);
    setTailored({
      mode:cv.data?'template':'preserve', resumeData:cv.data ?? undefined,
      latex:cv.latex, style:cv.style, preambleLocked:!cv.data,
      changesSummary:['Restored a saved CV'], warnings:[], diff:[],
      afterPercent:description.trim()?compareResume(text,description).percent:null,
    });
    setCvStyle(cv.style);
    setCvFileName(cv.name);
    setSavedHistory(false);
  },assistantBusy);

  function saveVersion(original?:StructuredResume) {
    if (!tailored && (original || texSource.trim())) {
      archive.store({name:cvFileName,style:cvStyle,data:original,
        latex:original?renderResumeLatex(original,cvStyle):texSource});
    }
    setVersions(v => checkpoint(v, {tailored, style:cvStyle, cvFileName}));
  }

  function moveVersion(direction: 'undo' | 'redo') {
    if (assistantBusy) return;
    const step = stepVersion(versions, {tailored, style:cvStyle, cvFileName}, direction);
    if (!step) return;
    setVersions(step.next);
    setTailored(step.target.tailored);
    setCvStyle(step.target.style);
    setCvFileName(step.target.cvFileName);
    setSavedHistory(false);
    setSavedHistory(false);
    setAssistantMessages(msgs => [...msgs, {
      id: crypto.randomUUID(), role:'assistant', text: direction === 'undo' ? 'Undid the last CV change.' : 'Restored the CV change.',
    }]);
  }

  const historyControls = <>{archive.button}{(versions.past.length || versions.future.length) ? (
    <div className="cv-version-controls" role="group" aria-label="Reviewed CV changes">
      <button className="assistant-icon-pill" type="button" disabled={!versions.past.length || assistantBusy} onClick={() => moveVersion('undo')}><Undo2 size={14}/> Undo</button>
      <button className="assistant-icon-pill" type="button" disabled={!versions.future.length || assistantBusy} onClick={() => moveVersion('redo')}><Redo2 size={14}/> Redo</button>
    </div>
  ) : null}</>;

  function invalidateRedo() {
    setVersions(v => v.future.length ? {...v, future:[]} : v);
  }

  async function runAssistant(instruction: string) {
    if (assistantBusy || !instruction.trim()) return;
    const revision = versionRef.current;
    const userMsg: AssistantChatMessage = { id: crypto.randomUUID(), role: 'user', text: instruction };
    const priorHistory = assistantMessages.slice(-8).map(({ role, text }) => ({ role, text }));
    setAssistantMessages((msgs) => [...msgs, userMsg]);
    setAssistantBusy(true);

    try {
      const activeMode = texSource.trim() && tailored?.mode !== 'template' ? 'preserve' : tailored?.mode ?? null;
      const response = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          instruction,
          activeSection: section,
          messages: priorHistory,
          resumeData: tailored?.resumeData ?? null,
          latexSource: activeMode === 'preserve' ? (tailored?.latex || texSource) : '',
          latexMode: activeMode,
          plainResume: resume,
          jobDescription: description,
          cvFileName,
          style: cvStyle,
          useUploadedPdf: !tailored?.resumeData && activeMode !== 'preserve' && Boolean(resumeName) && !resumeEdited,
          useRag: ragEnabled ? true : undefined,
          workspaceSummary: {
            notesDocs: chats.notes.documents.map((d) => d.name),
            hasSavedResume: Boolean(resumeName),
          },
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'AI Assistant request failed.');
      }

      const data = await response.json() as {
        reply: string;
        changes?: string[];
        originalResume?: StructuredResume;
        updatedResume?: StructuredResume;
        updatedLatex?: string;
        stylePatch?: Partial<ResumeStyle>;
        detectedStyle?: Partial<ResumeStyle>;
        cvFileName?: string;
        download?: 'pdf' | 'docx' | 'tex' | 'overleaf';
        saveToHistory?: boolean;
        navigate?: 'notes' | 'resume' | 'history' | 'study';
        warnings?: string[];
        sources?: AssistantSourceItem[];
      };

      const willMutate = Boolean(data.updatedResume || data.updatedLatex || data.stylePatch || data.detectedStyle || data.cvFileName);
      let editOutcome: AssistantChatMessage['editOutcome'];
      if (willMutate) {
        const plan = planReview({
          resume: tailored?.resumeData ?? data.originalResume, text: resume,
          latex: tailored?.latex || texSource, style: cvStyle, name: cvFileName,
        }, {...data, stylePatch: {...data.detectedStyle, ...data.stylePatch}});
        const note = [
          data.saveToHistory && 'Applying will save the selected result to History.',
          data.download && 'Applying will export the selected result to ' + data.download + '.',
        ].filter(Boolean).join(' ');
        if (revision !== versionRef.current) throw new Error('The CV changed while processing. Please retry the edit.');
        const accepted = await requestReview(plan.changes, note);
        if (!accepted.length) {
          setAssistantMessages(messages => [...messages, {
            id: crypto.randomUUID(), role: 'assistant', text: plan.changes.length ? 'Changes discarded.' : 'No changes to review.',
            editOutcome: plan.changes.length ? 'discarded' : undefined,
          }]);
          return;
        }
        if (revision !== versionRef.current) throw new Error('The CV changed during review. Please retry the edit.');
        const selected = plan.apply(accepted);
        editOutcome = accepted.length === plan.changes.length ? 'applied' : 'mixed';
        data.updatedResume = selected.updatedResume;
        data.updatedLatex = selected.updatedLatex;
        data.detectedStyle = undefined;
        data.stylePatch = selected.stylePatch;
        data.cvFileName = selected.cvFileName;
        data.changes = accepted.map(i => plan.changes[i].label);
        data.reply = 'Applied ' + accepted.length + ' of ' + plan.changes.length + ' changes.';
        saveVersion(data.originalResume);
        setSavedHistory(false);
      }

      const nextStyle: ResumeStyle = {
        ...cvStyle,
        ...(data.detectedStyle ?? {}),
        ...(data.stylePatch ?? {}),
      };
      if (data.detectedStyle || data.stylePatch) setCvStyle(nextStyle);

      const nextFileName = data.cvFileName || cvFileName;
      if (data.cvFileName) {
        setCvFileName(nextFileName);
        setSavedHistory(false);
      }

      let nextTailored = tailored;
      if (data.updatedLatex) {
        const baseLatex = tailored?.latex || texSource;
        const diff = baseLatex ? buildLineDiff(baseLatex, data.updatedLatex) : [];
        const afterMatch = description.trim() ? compareResume(latexToPlainText(data.updatedLatex), description) : null;
        nextTailored = {
          latex: data.updatedLatex,
          changesSummary: data.changes ?? [],
          mode: 'preserve',
          preambleLocked: true,
          warnings: data.warnings ?? [],
          diff,
          afterPercent: afterMatch?.percent ?? null,
        };
        setTailored(nextTailored);
        setSavedHistory(false);
      } else if (data.updatedResume) {
        const rendered = renderResumeLatex(data.updatedResume, nextStyle);
        const afterMatch = description.trim()
          ? compareResume(structuredResumeToPlainText(data.updatedResume), description)
          : null;
        nextTailored = {
          latex: rendered,
          changesSummary: data.changes ?? [],
          mode: 'template',
          preambleLocked: false,
          warnings: data.warnings ?? [],
          diff: [],
          resumeData: data.updatedResume,
          style: nextStyle,
          afterPercent: afterMatch?.percent ?? tailored?.afterPercent ?? null,
          addedKeywords: tailored?.addedKeywords,
        };
        setTailored(nextTailored);
        setSavedHistory(false);
      }

      const actions: string[] = [];
      if (data.cvFileName) actions.push(`Renamed to "${nextFileName}"`);
      if (data.stylePatch) actions.push('Updated style');

      const slug = safeFileSlug(nextFileName, 'tailored-resume');
      const latexForExport = nextTailored?.mode === 'template' && nextTailored.resumeData
        ? renderResumeLatex(nextTailored.resumeData, nextStyle)
        : (nextTailored?.latex || texSource);

      if (data.download && nextTailored) {
        if (data.download === 'pdf' && nextTailored.resumeData) {
          downloadResumePdf(nextTailored.resumeData, nextStyle, `${slug}.pdf`);
          actions.push(`Downloaded ${slug}.pdf`);
        } else if (data.download === 'docx' && nextTailored.resumeData) {
          downloadResumeDocx(nextTailored.resumeData, nextStyle, `${slug}.docx`);
          actions.push(`Downloaded ${slug}.docx`);
        } else if (data.download === 'tex' && latexForExport) {
          downloadTexFile(latexForExport, `${slug}.tex`);
          actions.push(`Downloaded ${slug}.tex`);
        } else if (data.download === 'overleaf' && latexForExport) {
          openLatexInOverleaf(latexForExport, `${slug}.tex`);
          actions.push('Opened in Overleaf');
        } else if (latexForExport && (data.download === 'pdf' || data.download === 'docx')) {
          downloadTexFile(latexForExport, `${slug}.tex`);
          actions.push(`Exported ${slug}.tex (Overleaf-locked mode)`);
        }
      } else if (data.download && !nextTailored) {
        actions.push('No generated CV yet to download');
      }

      if (data.saveToHistory && nextTailored) {
        const res = await fetch('/api/history', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            kind: 'resume',
            title: nextFileName.trim().slice(0, 140) || 'Tailored CV',
            content: latexForExport,
            metadata: {
              matchBefore: null,
              matchAfter: nextTailored.afterPercent,
              addedKeywords: nextTailored.addedKeywords ?? [],
              resumeData: nextTailored.resumeData,
              style: nextStyle,
            },
          }),
        });
        if (res.ok) {
          setSavedHistory(true);
          actions.push('Saved to History');
        } else {
          actions.push('Could not save to History');
        }
      }

      if (data.navigate) {
        if (data.navigate === 'study') {
          navigateTo('notes', 'study');
          actions.push('Opened Study tools');
        } else {
          navigateTo(data.navigate, 'chat');
          actions.push(`Opened ${sections[data.navigate].label}`);
        }
      }

      setAssistantMessages((msgs) => [
        ...msgs,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: data.reply,
          editOutcome,
          changes: data.changes,
          warnings: data.warnings,
          actions,
          sources: data.sources,
        },
      ]);
    } catch (err) {
      setAssistantMessages((msgs) => [
        ...msgs,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Something went wrong with the AI Assistant.',
          error: true,
        },
      ]);
    } finally {
      setAssistantBusy(false);
    }
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>, target: ActiveChatSection) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (activeChat && activeChat.question.trim() && activeChat.documents.length && !busy) {
        void ask(target, activeChat.question);
      }
    }
  }

  return (
    <div className="shell">
      <header className="workspace-header">
        <div className="brand">
          <div className="brand-icon"><BookOpen size={22} /></div>
          <div>DocSamvaad</div>
        </div>
        <nav aria-label="Workspaces">
          {(Object.keys(sections) as Section[]).map((key) => {
            const Icon = sections[key].icon;
            return (
              <button
                key={key}
                data-section={key}
                className={section === key ? 'nav-item selected' : 'nav-item'}
                aria-current={section === key ? 'page' : undefined}
                onClick={() => navigateTo(key, 'chat')}
              >
                <Icon size={19} /><span className="wide-label">{sections[key].label}</span><span className="short-label">{key === "resume" ? "Matcher" : key === "notes" ? "Notes" : sections[key].label}</span>
              </button>
            );
          })}
        </nav>
        <div className="account">
          <ThemeToggle />
          <button type="button" className="avatar" aria-label="Account menu" popoverTarget="profile-menu" title={name}>
            {initials}
          </button>
          <div id="profile-menu" popover="auto">
            <strong>{name}</strong>
            <small>{email}</small>
            <button onClick={() => void signOut()}><LogOut size={16} /> Sign out</button>
            <button className="delete-account" onClick={() => deleteDialog.current?.showModal()}>Delete Account</button>
          </div>
        </div>
      </header>

      <main>
        {dialog}
        {archive.dialog}

        <dialog
          className="card delete-dialog"
          ref={deleteDialog}
          aria-labelledby="delete-title"
          onCancel={(event) => { if (deleting) event.preventDefault(); }}
          onClose={() => { deleteDialog.current?.querySelector('form')?.reset(); setDeleteError(''); }}
        >
          <form className="login-form" onSubmit={deleteAccount}>
            <h2 id="delete-title">Permanently delete your account?</h2>
            <p>This will delete <strong>{email}</strong> and all its PDFs, saved resume, study decks, and chat history. This cannot be undone.</p>
            <label>Current password<input type="password" name="password" required autoComplete="current-password" disabled={deleting} /></label>
            {deleteError && <p role="alert" className="error">{deleteError}</p>}
            <div className="delete-actions">
              <button type="button" className="sample" disabled={deleting} onClick={() => deleteDialog.current?.close()}>Cancel</button>
              <button type="submit" className="primary" disabled={deleting}>{deleting ? 'Deleting…' : 'Delete Account'}</button>
            </div>
          </form>
        </dialog>

        <PdfPreview target={preview} onClose={() => setPreview(null)} />

        <div className={section === 'history' ? 'main-content' : 'main-content editor-mode'}>
          {signOutError && <p className="error" role="alert">{signOutError}</p>}
          {!ready ? (
            <div className="card resume-card resume-body">
              {loadError ? (
                <>
                  <p className="error" role="alert">{loadError}</p>
                  <button className="sample" onClick={() => { setLoadError(''); setReload(reload + 1); }}>Retry loading your workspace</button>
                </>
              ) : (
                <OrbitalLoader label="Loading your workspace..." size={10} />
              )}
            </div>
          ) : section === 'history' ? (
            <HistoryPanel
              onOpenWorkspace={(_target, openStudy) => navigateTo('notes', openStudy ? 'study' : 'chat')}
            />
          ) : section === 'editor' ? (
            <CvEditorPanel
              resume={resume}
              resumeName={resumeName}
              onResumeUploaded={(uploadedName, uploadedText) => {
                setResumeName(uploadedName);
                setResume(uploadedText);
                setResumeEdited(false);
              }}
              style={cvStyle}
              onStyleChange={value => { invalidateRedo(); setCvStyle(value); }}
              tailored={tailored}
              onTailoredChange={value => { invalidateRedo(); setTailored(value); }}
              cvFileName={cvFileName}
              onCvFileNameChange={value => { invalidateRedo(); setCvFileName(value); }}
              savedHistory={savedHistory}
              onSavedHistoryChange={setSavedHistory}
              texSource={texSource}
              onTexSourceChange={setTexSource}
              onTexNameChange={setTexName}
              assistantMessages={assistantMessages}
              assistantBusy={assistantBusy}
              historyControls={historyControls}
              ragEnabled={ragEnabled}
              onToggleRag={() => setRagEnabled((prev) => !prev)}
              onAssistantSend={(text) => void runAssistant(text)}
              onAssistantClear={() => setAssistantMessages([])}
            />
          ) : section !== 'resume' && activeChat && chatMode ? (
            <section className={`card cv-studio-card notes-studio-card ${subTab === 'study' ? 'study-notebook' : ''}`} aria-labelledby="conversation-title">
              <div className="cv-studio-topbar notes-toolbar">
                <div className="cv-studio-inputs">
                  <div className="overleaf-file-tab">
                    <BookOpen size={14} />
                    <span id="conversation-title">Notes chat</span>
                    <span className="ov-page-pill">{activeChat.documents.length} PDF{activeChat.documents.length === 1 ? '' : 's'}</span>
                  </div>
                  <div className="overleaf-mode-switch" role="tablist" aria-label="Workspace mode">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={subTab === 'chat'}
                      className={subTab === 'chat' ? 'ov-mode active' : 'ov-mode'}
                      onClick={() => navigateTo(section, 'chat')}
                    >
                      <Quote size={13} /> Chat
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={subTab === 'study'}
                      className={subTab === 'study' ? 'ov-mode active' : 'ov-mode'}
                      onClick={() => navigateTo(section, 'study')}
                    >
                      <Layers size={13} /> Study {activeChat.decks.length > 0 && `(${activeChat.decks.length})`}
                    </button>
                  </div>
                </div>
                <div className="cv-studio-file-actions">
                  {subTab === 'chat' && turnCount > 0 && (
                    <>
                      <button
                        type="button"
                        className="ov-bar-btn"
                        title="Export chat as Markdown"
                        aria-label="Export chat as Markdown"
                        onClick={() => exportConversationMarkdown(chatMode.label, activeChat.turns)}
                      >
                        <Download size={13} /> Export
                      </button>
                      <button
                        type="button"
                        className="ov-bar-btn danger"
                        title="Clear conversation"
                        aria-label="Clear conversation"
                        disabled={!!busy}
                        onClick={() => void clear(section)}
                      >
                        <Trash2 size={13} /> Clear
                      </button>
                    </>
                  )}
                  <button type="button" className="sample sources-toggle mobile-sources" aria-expanded={showSources} onClick={() => setShowSources(!showSources)}>
                    {showSources ? "Back to workspace" : "Sources (" + activeChat.documents.length + ")"}
                  </button>
                  <button type="button" className="sample sources-toggle desktop-sources" aria-expanded={!collapseSources} onClick={() => setCollapseSources(!collapseSources)}>
                    {collapseSources ? "Show sources" : "Hide sources"}
                  </button>
                </div>
              </div>
              <div className={["notes-studio-split", showSources && "sources-open", collapseSources && "sources-collapsed"].filter(Boolean).join(" ")}>
                <div className="notes-main-pane">
                  {subTab === 'study' ? (
                    <div className="notes-study-scroll">
                      <StudyPanel
                        workspace={section}
                        documents={activeChat.documents}
                        selectedDocIds={activeChat.selectedDocIds}
                        decks={activeChat.decks}
                        onDeckCreated={(deck) => updateChat(section, (chat) => ({ ...chat, decks: [deck, ...chat.decks] }))}
                        onDeckDeleted={(id) => updateChat(section, (chat) => ({ ...chat, decks: chat.decks.filter((deck) => deck.id !== id) }))}
                        onPreviewCitation={(citation) => {
                          const doc = activeChat.documents.find(({ id }) => id === citation.documentId);
                          if (doc?.hasPdf) setPreview({ documentId: doc.id, name: doc.name, page: citation.page });
                        }}
                      />
                    </div>
                  ) : (
                    <>
                      <div className="thread notes-thread" ref={threadRef} aria-live="polite">
                      {!turnCount && (
                        <div className="welcome">
                          <div className="notes-paper-stack" aria-hidden="true">
                            <div className="notes-paper">
                              <span>PDF</span>
                              <i /><i /><i /><i />
                            </div>
                          </div>
                          <h3>{activeChat.documents.length ? "What would you like to know?" : "Start with a PDF"}</h3>
                          <p>{activeChat.documents.length ? 'Ask a question (Ctrl+K to focus) or try one of these prompts.' : 'Add a PDF up to 4 MB to ask your first question.'}</p>
                          {!activeChat.documents.length ? (
                            <div className="start-actions">
                              <button className="primary" disabled={!!loading} onClick={() => pdfInput.current?.click()}><FileText size={15} /> Upload PDF</button>
                              <button className="sample" disabled={!!loading} onClick={() => void upload(undefined, section, true)}>Try a sample document</button>
                            </div>
                          ) : <div className="prompts">
                            {chatMode.questions.map((question) => (
                              <button key={question} onClick={() => updateChat(section, (chat) => ({ ...chat, question }))}>
                                {question}<ArrowRight size={15} />
                              </button>
                            ))}
                          </div>}
                        </div>
                      )}
                      {activeChat.turns.map(({ id, question, answer, streamingText, streamingCitations, rewrittenQuery }) => {
                        const citations = answer?.citations ?? streamingCitations ?? [];
                        const displayedText = answer?.text ?? streamingText ?? '';
                        const rewriteLabel = answer?.rewrittenQuery ?? rewrittenQuery;
                        return (
                          <div key={id} className="turn">
                            <div className="user-message">{question}</div>
                            <div className="answer">
                              <div className="answer-heading-row">
                                <div className="answer-heading">
                                  <BookOpen size={16} /> DocSamvaad
                                  {answer && (
                                    <span className={answer.mode === 'generated' ? 'mode-pill generated' : 'mode-pill excerpts'}>
                                      {answer.mode === 'generated' ? 'AI summary' : 'Source excerpts'}
                                    </span>
                                  )}
                                </div>
                                {answer && (
                                  <div className="header-actions">
                                    <button
                                      type="button"
                                      className="icon-button"
                                      aria-label="Save answer to History"
                                      title="Save answer to History"
                                      onClick={() => void saveTurnToHistory(section, id, question, answer)}
                                    >
                                      {savedTurnId === id ? <Check size={14} /> : <Bookmark size={14} />}
                                    </button>
                                    <button
                                      type="button"
                                      className="icon-button"
                                      aria-label="Copy answer"
                                      title="Copy answer"
                                      onClick={() => copyAnswer(id, answer.text)}
                                    >
                                      {copiedId === id ? <Check size={14} /> : <Copy size={14} />}
                                    </button>
                                  </div>
                                )}
                              </div>
                              {rewriteLabel && (
                                <p className="rewrite-hint">Searched as: “{rewriteLabel}”</p>
                              )}
                              {answer || displayedText ? (
                                <>
                                  <MarkdownAnswer text={displayedText} turnId={id} maxCitations={citations.length} />
                                  {!answer && <span className="stream-cursor" aria-hidden="true" />}
                                  {citations.map((citation, sourceIndex) => {
                                    const doc = activeChat.documents.find(({ id: docId }) => docId === citation.documentId);
                                    return (
                                      <details
                                        className="source"
                                        key={sourceIndex}
                                        id={`${id}-${sourceIndex + 1}`}
                                        open={answer?.mode === 'excerpts' || undefined}
                                      >
                                        <summary>
                                          <span className="source-number">{sourceIndex + 1}</span>
                                          <span>{citation.document}</span>
                                          <span className="page-pill">Page {citation.page}</span>
                                          {!doc && <span className="removed-pill">Removed</span>}
                                        </summary>
                                        <blockquote>{citation.excerpt}</blockquote>
                                        {doc?.hasPdf && (
                                          <div className="source-actions">
                                            <button
                                              type="button"
                                              className="link-button"
                                              onClick={() => setPreview({ documentId: doc.id, name: doc.name, page: citation.page })}
                                            >
                                              <Eye size={14} /> Preview page {citation.page}
                                            </button>
                                            <a
                                              className="source-link"
                                              href={`/api/document/${doc.id}#page=${citation.page}`}
                                              target="_blank"
                                              rel="noreferrer"
                                            >
                                              Open tab <ArrowRight size={13} />
                                            </a>
                                          </div>
                                        )}
                                      </details>
                                    );
                                  })}
                                </>
                              ) : (
                                <p>Searching your sources…</p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      </div>
                      {errors[section] && <p className="error workspace-error" role="alert">{errors[section]}</p>}
                      {activeChat.selectedDocIds.length > 0 && (
                        <div className="filter-banner">
                          <span>Searching {activeChat.selectedDocIds.length} selected source{activeChat.selectedDocIds.length === 1 ? '' : 's'}</span>
                          <button type="button" className="link-button" onClick={() => updateChat(section, (chat) => ({ ...chat, selectedDocIds: [] }))}>
                            Search all
                          </button>
                        </div>
                      )}
                      <div className="notes-composer-dock">
                        <form className="composer notes-composer" onSubmit={(event) => { event.preventDefault(); void ask(section, activeChat.question); }}>
                          <textarea
                            ref={composerRef}
                            rows={1}
                            aria-label="Question"
                            placeholder="Ask about your PDFs…"
                            maxLength={700}
                            value={activeChat.question}
                            onKeyDown={(event) => onComposerKeyDown(event, section)}
                            onChange={(event) => updateChat(section, (chat) => ({ ...chat, question: event.target.value }))}
                          />
                          <button
                            className="send"
                            type="submit"
                            aria-label="Send question"
                            disabled={!!busy || !activeChat.question.trim() || !activeChat.documents.length}
                          >
                            <ArrowUp size={18} />
                          </button>
                        </form>
                        <span className="assistant-hint">Enter to send · Shift+Enter for new line</span>
                      </div>
                    </>
                  )}
                </div>

                <aside className="notes-sources-pane" aria-labelledby="sources-title">
                  <div className="overleaf-left-header">
                    <div className="overleaf-file-tab">
                      <LibraryBig size={14} />
                      <span id="sources-title">Sources</span>
                    </div>
                    <span className="ov-page-pill">{activeChat.documents.length}</span>
                  </div>
                  <div className="library-body notes-sources-scroll">
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    ref={pdfInput}
                    hidden
                    onChange={(event) => {
                      void upload(event.target.files?.[0], section);
                      event.target.value = '';
                    }}
                  />
                  <button
                    className={dragging ? 'upload dragging' : 'upload'}
                    disabled={!!loading}
                    onClick={() => pdfInput.current?.click()}
                    onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(event) => handleDrop(event, section)}
                  >
                    <span className="upload-icon"><Plus size={18} /></span>
                    <strong>{loading === section ? 'Reading PDF…' : dragging ? 'Drop PDF here' : chatMode.upload}</strong>
                    <small>Drag &amp; drop or click · up to 4 MB</small>
                  </button>

                  {notices[section] && <p className="notice" role="status">{notices[section]}</p>}

                  <div className="document-list">
                    {activeChat.documents.map((doc) => {
                      const selected = activeChat.selectedDocIds.includes(doc.id);
                      return (
                        <div className={selected ? 'document selected-doc' : 'document'} key={doc.id}>
                          <input
                            type="checkbox"
                            className="doc-check"
                            checked={selected}
                            aria-label={`Filter chat and study tools to ${doc.name}`}
                            onChange={() => toggleDocFilter(section, doc.id)}
                          />
                          <FileText size={17} />
                          <div>
                            {renamingDocId === doc.id ? (
                              <input
                                type="text"
                                className="doc-rename-input"
                                aria-label="Rename document"
                                maxLength={250}
                                autoFocus
                                value={renameDocValue}
                                onChange={(event) => setRenameDocValue(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter') {
                                    event.preventDefault();
                                    void renameDocument(section, doc.id);
                                  }
                                  if (event.key === 'Escape') setRenamingDocId(null);
                                }}
                                onBlur={() => setRenamingDocId(null)}
                              />
                            ) : (
                              <>
                                <strong title={doc.name}>{doc.name}</strong>
                                <small>
                                  {doc.pageCount} {doc.pageCount === 1 ? 'page' : 'pages'}
                                  {doc.needsReindex && ' · Needs re-index'}
                                </small>
                              </>
                            )}
                          </div>
                          <div className="doc-actions">
                            {doc.needsReindex && (
                              <button
                                type="button"
                                className="icon-button warn-icon"
                                title="Re-index with current embedding model"
                                aria-label={`Re-index ${doc.name}`}
                                disabled={!!reindexingId || !!loading}
                                onClick={() => void reindex(section, doc)}
                              >
                                <RefreshCw size={14} className={reindexingId === doc.id ? 'spin' : undefined} />
                              </button>
                            )}
                            {renamingDocId === doc.id ? (
                              <button
                                type="button"
                                className="icon-button"
                                title="Save name"
                                aria-label="Save document name"
                                onMouseDown={(event) => {
                                  event.preventDefault();
                                  void renameDocument(section, doc.id);
                                }}
                              >
                                <Check size={14} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="icon-button"
                                title="Rename source"
                                aria-label={`Rename ${doc.name}`}
                                disabled={!!loading}
                                onClick={() => {
                                  setRenamingDocId(doc.id);
                                  setRenameDocValue(doc.name);
                                }}
                              >
                                <Pencil size={13} />
                              </button>
                            )}
                            {doc.hasPdf && (
                              <button
                                type="button"
                                className="icon-button"
                                title="Preview PDF"
                                aria-label={`Preview ${doc.name}`}
                                onClick={() => setPreview({ documentId: doc.id, name: doc.name, page: 1 })}
                              >
                                <Eye size={14} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={`Remove ${doc.name}`}
                              title="Remove source"
                              disabled={!!loading || busy === section}
                              onClick={() => void remove(section, doc)}
                            >
                              <X size={15} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {!activeChat.documents.some(({ sampleId }) => sampleId === chatMode.sample) && (
                    <button className="sample" disabled={!!loading} onClick={() => void upload(undefined, section, true)}>
                      <FileText size={16} /> Try a sample document <ArrowRight size={15} />
                    </button>
                  )}
                  <p className="source-hint">
                    <CircleHelp size={16} />
                    {activeChat.documents.length > 0
                      ? 'Checkboxes scope questions & flashcards to specific PDFs.'
                      : 'Questions use the PDFs you add to this workspace.'}
                  </p>
                  </div>
                </aside>
              </div>
            </section>
          ) : (
            <ResumePanel
              requestReview={requestReview}
              saveVersion={saveVersion}
              versionRef={versionRef}
              resume={resume}
              resumeName={resumeName}
              loading={loading === 'resume'}
              error={errors.resume}
              notice={notices.resume}
              onResumeChange={handleResumeChange}
              onUpload={(file) => void upload(file, 'resume')}
              onRemoveResume={() => void removeResume()}
              description={description}
              onDescriptionChange={setDescription}
              texSource={texSource}
              onTexSourceChange={setTexSource}
              texName={texName}
              onTexNameChange={setTexName}
              style={cvStyle}
              onStyleChange={value => { invalidateRedo(); setCvStyle(value); }}
              tailored={tailored}
              onTailoredChange={value => { invalidateRedo(); setTailored(value); }}
              cvFileName={cvFileName}
              onCvFileNameChange={value => { invalidateRedo(); setCvFileName(value); }}
              savedHistory={savedHistory}
              onSavedHistoryChange={setSavedHistory}
              resumeEdited={resumeEdited}
              onResumeEditedChange={setResumeEdited}
              assistantMessages={assistantMessages}
              assistantBusy={assistantBusy}
              historyControls={historyControls}
              ragEnabled={ragEnabled}
              onToggleRag={() => setRagEnabled((prev) => !prev)}
              onAssistantSend={(text) => void runAssistant(text)}
              onAssistantClear={() => setAssistantMessages([])}
            />
          )}
        </div>
      </main>
    </div>
  );
}
