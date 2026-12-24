'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createAuthClient } from 'better-auth/react';
import {
  ArrowDownToLine, ArrowRight, ArrowUp, BookOpen, BriefcaseBusiness, ChevronRight, CircleHelp,
  FileText, GraduationCap, LibraryBig, LogOut, Plus, Quote, Sparkles, Trash2, X,
} from 'lucide-react';
import { compareResume, MAX_PDF_BYTES } from '@/lib/study';
import type { Answer, ChatSection, SavedDocument, SavedTurn } from '@/lib/study';

const authClient = createAuthClient();

const sections = {
  notes: {
    label: 'Notes chat', icon: BookOpen, title: 'Talk to your notes.',
    description: 'Ask questions about your PDFs and find the pages that support each answer.',
    upload: 'Add notes PDF', empty: 'Add a PDF to ask your first question.',
    sample: 'sample-notes',
    questions: ['How does spaced repetition work?', 'What is active recall?', 'How do I practise interleaving?'],
  },
  faq: {
    label: 'College FAQ', icon: GraduationCap, title: 'Find campus answers.',
    description: 'Ask about admissions, campus services, or policies using the college documents you provide.',
    upload: 'Add college PDF', empty: 'Add a handbook or an FAQ PDF to get started.',
    sample: 'sample-faq',
    questions: ['What are the library hours?', 'How do I request a transcript?', 'Where can I book a careers appointment?'],
  },
  resume: {
    label: 'Resume matcher', icon: BriefcaseBusiness, title: 'See how your resume fits.',
    description: 'Compare your resume with a job description and see which terms overlap.',
  },
} as const;

type Section = keyof typeof sections;
type Turn = { id: string; question: string; answer?: Answer };
type ChatState = Record<ChatSection, { documents: SavedDocument[]; turns: Turn[]; question: string }>;
const initialChats: ChatState = {
  notes: { documents: [], turns: [], question: '' },
  faq: { documents: [], turns: [], question: '' },
};

function workspaceUrl(section: ChatSection) {
  return '/api/workspace?workspace=' + section;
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

function CitationLinks({ text, id }: { text: string; id: string }) {
  return text.split(/(\[\d+\])/).map((part, index) => {
    const reference = /^\[(\d+)\]$/.exec(part);
    return reference ? <a key={index} className="inline-citation" href={'#' + id + '-' + reference[1]}>{reference[1]}</a> : part;
  });
}

export function Workspace({ name, email }: { name: string; email: string }) {
  const [section, setSection] = useState<Section>('notes');
  const [chats, setChats] = useState(initialChats);
  const [busy, setBusy] = useState<ChatSection | null>(null);
  const [loading, setLoading] = useState<Section | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Section, string>>>({});
  const [resume, setResume] = useState('');
  const [resumeName, setResumeName] = useState('');
  const [description, setDescription] = useState('');
  const [match, setMatch] = useState<ReturnType<typeof compareResume> | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [signOutError, setSignOutError] = useState('');
  const threadEnd = useRef<HTMLDivElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const resumeInput = useRef<HTMLInputElement>(null);
  const current = sections[section];
  const CurrentIcon = current.icon;
  const activeChat = section === 'resume' ? null : chats[section];
  const chatMode = section === 'resume' ? null : sections[section];
  const turnCount = activeChat?.turns.length ?? 0;

  useEffect(() => {
    const controller = new AbortController();
    function read(key: ChatSection) {
      return requestJson<{ documents: SavedDocument[]; turns: SavedTurn[] }>(
        workspaceUrl(key), { signal: controller.signal },
      );
    }
    const storedResume = requestJson<{ name: string; text: string } | null>('/api/resume', { signal: controller.signal });
    Promise.all([read('notes'), read('faq'), storedResume]).then(([notes, faq, saved]) => {
      if (controller.signal.aborted) return;
      setChats({
        notes: { ...notes, question: '' },
        faq: { ...faq, question: '' },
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
    if (turnCount) threadEnd.current?.scrollIntoView({ block: 'nearest' });
  }, [turnCount]);

  function updateChat(key: ChatSection, update: (previous: ChatState[ChatSection]) => ChatState[ChatSection]) {
    setChats((previous) => ({ ...previous, [key]: update(previous[key]) }));
  }

  function setError(key: Section, error?: string) {
    setErrors((previous) => ({ ...previous, [key]: error }));
  }

  async function upload(file: File | undefined, target: Section, sample = false) {
    if ((!file && !sample) || loading) return;
    setLoading(target);
    setError(target);
    try {
      if (file && file.size > MAX_PDF_BYTES) throw new Error('Choose a PDF up to 4 MB.');
      const data = new FormData();
      data.set('workspace', target);
      if (file) data.set('pdf', file);
      if (sample) data.set('sample', 'true');
      const options = { method: 'POST', body: data };
      if (target === 'resume') {
        const saved = await requestJson<{ name: string; text: string }>('/api/pdf', options);
        setResume(saved.text);
        setResumeName(saved.name);
        setMatch(null);
      } else {
        const document = await requestJson<SavedDocument>('/api/pdf', options);
        updateChat(target, (chat) => ({ ...chat, documents: [...chat.documents, document] }));
      }
    } catch (error) {
      setError(target, error instanceof Error ? error.message : 'Could not read your PDF.');
    } finally {
      setLoading(null);
    }
  }

  async function ask(target: ChatSection, question: string) {
    const value = question.trim();
    if (!value || !chats[target].documents.length || busy) return;
    const pending = { id: crypto.randomUUID(), question: value };
    setError(target);
    setBusy(target);
    updateChat(target, (chat) => ({ ...chat, question: '', turns: [...chat.turns, pending] }));
    try {
      const turn = await requestJson<SavedTurn>(workspaceUrl(target), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: value }),
      });
      updateChat(target, (chat) => ({ ...chat, turns: chat.turns.map((existing) =>
        existing.id === pending.id ? turn : existing) }));
    } catch (error) {
      setError(target, error instanceof Error ? error.message : 'Could not save the answer.');
      updateChat(target, (chat) => ({
        ...chat, question: chat.question || value, turns: chat.turns.filter(({ id }) => id !== pending.id),
      }));
    } finally {
      setBusy(null);
    }
  }

  async function clear(target: ChatSection) {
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

  async function remove(target: ChatSection, document: SavedDocument) {
    setError(target);
    setLoading(target);
    try {
      await requestJson<void>('/api/document/' + document.id, { method: 'DELETE' });
      updateChat(target, (chat) => ({ ...chat, documents: chat.documents.filter(({ id }) => id !== document.id) }));
    } catch (error) {
      setError(target, error instanceof Error ? error.message : 'Could not remove the document.');
    } finally {
      setLoading(null);
    }
  }

  async function removeResume() {
    setError('resume');
    setLoading('resume');
    try {
      await requestJson<void>('/api/resume', { method: 'DELETE' });
      setResume('');
      setResumeName('');
      setMatch(null);
    } catch (error) {
      setError('resume', error instanceof Error ? error.message : 'Could not remove the saved resume.');
    } finally {
      setLoading(null);
    }
  }

  const deleteDialog = useRef<HTMLDialogElement>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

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
      window.location.reload();
    } catch {
      setSignOutError('Could not sign out. Try again.');
    }
  }

  function submitMatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (resume.trim() && description.trim()) setMatch(compareResume(resume, description));
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon"><BookOpen size={22} /></div>
          <div>DocSamvaad<span>Student workspace</span></div>
        </div>
        <nav aria-label="Workspaces">
          {(Object.keys(sections) as Section[]).map((key) => {
            const Icon = sections[key].icon;
            return <button key={key} className={section === key ? 'nav-item selected' : 'nav-item'}
              aria-current={section === key ? 'page' : undefined} onClick={() => setSection(key)}>
              <Icon size={19} /><span>{sections[key].label}</span><ChevronRight className="nav-arrow" size={15} />
            </button>;
          })}
        </nav>
        <div className="sidebar-footer"><LibraryBig size={17} /> Your study desk</div>
      </aside>

      <main>
        <header className="topbar"><span>Workspace</span><ChevronRight size={15} /><strong>{current.label}</strong>
          <div className="account"><span title={name}>{name}</span>
            <button className="delete-account" onClick={() => deleteDialog.current?.showModal()}>Delete Account</button><button className="icon-button" aria-label="Sign out" title="Sign out" onClick={() => void signOut()}><LogOut size={17} /></button></div>
        </header>
        <dialog className="card delete-dialog" ref={deleteDialog} aria-labelledby="delete-title"
          onCancel={(event) => { if (deleting) event.preventDefault(); }}
          onClose={() => { deleteDialog.current?.querySelector('form')?.reset(); setDeleteError(''); }}>
          <form className="login-form" onSubmit={deleteAccount}>
            <h2 id="delete-title">Permanently delete your account?</h2>
            <p>This will delete <strong>{email}</strong> and all its PDFs, saved resume, and chat history. This cannot be undone.</p>
            <label>Current password<input type="password" name="password" required autoComplete="current-password" disabled={deleting} /></label>
            {deleteError && <p role="alert" className="error">{deleteError}</p>}
            <div className="delete-actions">
              <button type="button" className="sample" disabled={deleting} onClick={() => deleteDialog.current?.close()}>Cancel</button>
              <button type="submit" className="primary" disabled={deleting}>{deleting ? 'Deleting…' : 'Delete Account'}</button>
            </div>
          </form>
        </dialog>
        <div className="main-content">
          {signOutError && <p className="error" role="alert">{signOutError}</p>}
          <section className="hero" aria-labelledby="workspace-heading">
            <div className="hero-copy">
              <div className="hero-icon"><CurrentIcon size={22} /></div>
              <h1 id="workspace-heading">{current.title}</h1>
              <p>{current.description}</p>
            </div>
            <div className="hero-art" aria-hidden="true"><div className="paper rear" /><div className="paper front"><CurrentIcon size={37} strokeWidth={1.25} /><i /><i /><i /></div><Sparkles className="art-sparkle" size={31} strokeWidth={1.4} /></div>
          </section>

          {!ready ? (
            <div className="card resume-card resume-body">
              {loadError ? <><p className="error" role="alert">{loadError}</p>
                <button className="sample" onClick={() => { setLoadError(''); setReload(reload + 1); }}>Retry loading your workspace</button></>
                : <p role="status">Loading your workspace...</p>}
            </div>
          ) : section !== 'resume' && activeChat && chatMode ? (
            <div className="workspace-grid">
              <section className="card conversation" aria-labelledby="conversation-title">
                <div className="card-header">
                  <div className="section-title"><Quote size={17} /><h2 id="conversation-title">Conversation</h2></div>
                  {turnCount > 0 && <button className="icon-button" title="Clear conversation" aria-label="Clear conversation" disabled={!!busy}
                    onClick={() => void clear(section)}><Trash2 size={17} /></button>}
                </div>
                <div className="thread" aria-live="polite">
                  {!turnCount && <div className="welcome">
                    <div className="welcome-icon"><Sparkles size={24} /></div>
                    <h3>What would you like to know?</h3>
                    <p>{activeChat.documents.length ? 'Ask a question or try one of these prompts.' : chatMode.empty}</p>
                    <div className="prompts">{chatMode.questions.map((question) => <button key={question}
                      onClick={() => updateChat(section, (chat) => ({ ...chat, question }))}>{question}<ArrowRight size={15} /></button>)}</div>
                  </div>}
                  {activeChat.turns.map(({ id, question, answer }) => {
                    return <div key={id} className="turn">
                      <div className="user-message">{question}</div>
                      <div className="answer"><div className="answer-heading"><Sparkles size={16} /> DocSamvaad</div>
                        {answer ? <>
                          <p><CitationLinks text={answer.text} id={id} /></p>
                          {answer.citations.map((citation, sourceIndex) => {
                            const document = activeChat.documents.find(({ id }) => id === citation.documentId);
                            return <details className="source" key={sourceIndex} id={id + '-' + (sourceIndex + 1)} open={answer.mode === 'excerpts' || undefined}>
                              <summary><span className="source-number">{sourceIndex + 1}</span><span>{citation.document}</span><span className="page-pill">Page {citation.page}</span></summary>
                              <blockquote>{citation.excerpt}</blockquote>
                              {document?.hasPdf && <a className="source-link" href={'/api/document/' + document.id + '#page=' + citation.page} target="_blank" rel="noreferrer">Open PDF page <ArrowRight size={14} /></a>}
                            </details>;
                          })}
                        </> : <p>Searching your sources…</p>}
                      </div>
                    </div>;
                  })}
                  <div ref={threadEnd} />
                </div>
                {errors[section] && <p className="error workspace-error" role="alert">{errors[section]}</p>}
                <form className="composer" onSubmit={(event) => { event.preventDefault(); void ask(section, activeChat.question); }}>
                  <input aria-label="Question" placeholder="Ask a question about your documents…" maxLength={700}
                    value={activeChat.question} onChange={(event) => updateChat(section, (chat) => ({ ...chat, question: event.target.value }))} />
                  <button className="send" type="submit" aria-label="Send question" disabled={!!busy || !activeChat.question.trim() || !activeChat.documents.length}><ArrowUp size={20} /></button>
                </form>
              </section>

              <aside className="card library" aria-labelledby="sources-title">
                <div className="card-header"><div className="section-title"><LibraryBig size={17} /><h2 id="sources-title">Sources</h2></div><span className="count">{activeChat.documents.length}</span></div>
                <div className="library-body">
                  <input type="file" accept="application/pdf,.pdf" ref={pdfInput} hidden onChange={(event) => {
                    void upload(event.target.files?.[0], section);
                    event.target.value = '';
                  }} />
                  <button className="upload" disabled={!!loading} onClick={() => pdfInput.current?.click()}>
                    <span className="upload-icon"><Plus size={18} /></span>
                    <strong>{loading === section ? 'Reading PDF…' : chatMode.upload}</strong><small>Up to 4 MB per file</small>
                  </button>
                  <div className="document-list">{activeChat.documents.map((document) => <div className="document" key={document.id}>
                    <FileText size={18} /><div><strong title={document.name}>{document.name}</strong><small>{document.pageCount} {document.pageCount === 1 ? 'page' : 'pages'}</small></div>
                    <button className="icon-button" aria-label={'Remove ' + document.name} title="Remove source"
                      disabled={!!loading || busy === section} onClick={() => void remove(section, document)}><X size={15} /></button>
                  </div>)}</div>
                  {!activeChat.documents.some(({ sampleId }) => sampleId === chatMode.sample) &&
                    <button className="sample" disabled={!!loading} onClick={() => void upload(undefined, section, true)}><FileText size={16} /> Try a sample document <ArrowRight size={15} /></button>}
                  <p className="source-hint"><CircleHelp size={16} /> {section === 'faq' ? 'Use official campus PDFs for questions about your college.' : 'Questions use the PDFs you add to this workspace.'}</p>
                </div>
              </aside>
            </div>
          ) : (
            <form className="card resume-card" onSubmit={submitMatch}>
              <div className="card-header"><div className="section-title"><BriefcaseBusiness size={17} /><h2>Compare resume and job</h2></div></div>
              <div className="resume-body">
                <div className="resume-fields">
                  <div className="field"><label htmlFor="resume">Your resume</label>
                    <input type="file" accept="application/pdf,.pdf" ref={resumeInput} hidden onChange={(event) => { void upload(event.target.files?.[0], 'resume'); event.target.value = ''; }} />
                    <button type="button" className="sample" disabled={!!loading} onClick={() => resumeInput.current?.click()}><ArrowDownToLine size={16} /> {loading === 'resume' ? 'Reading PDF…' : resumeName || 'Import resume PDF'}</button>
                    {resumeName && <div className="resume-actions">
                      <a className="source-link" href="/api/resume?pdf">Download saved PDF</a>
                      <button type="button" className="icon-button" disabled={!!loading} aria-label="Remove saved resume" title="Remove saved resume" onClick={() => void removeResume()}><Trash2 size={16} /></button>
                    </div>}
                    <textarea id="resume" placeholder="Or paste your resume here…" maxLength={50_000} value={resume}
                      onChange={(event) => { setResume(event.target.value); setMatch(null); }} />
                    {errors.resume && <p role="alert" className="error">{errors.resume}</p>}
                  </div>
                  <div className="field"><label htmlFor="job">Job description</label><textarea id="job" placeholder="Paste the role, responsibilities, and requirements…" maxLength={25_000} value={description}
                    onChange={(event) => { setDescription(event.target.value); setMatch(null); }} /></div>
                </div>
                <button type="submit" className="primary" disabled={!resume.trim() || !description.trim() || loading === 'resume'}>Compare resume <ArrowRight size={17} /></button>
                {match && <div className="match" aria-live="polite">
                  <h3>{match.percent === null ? 'Add more detail to the job description' : match.percent + '% keyword overlap'}</h3>
                  {match.percent !== null && <div className="match-columns">
                    <div><h4>Found in your resume</h4><div className="tags">{match.matched.length ? match.matched.map((term) => <span key={term}>{term}</span>) : 'No matching terms found.'}</div></div>
                    <div><h4>Missing from your resume</h4><div className="tags missing">{match.missing.length ? match.missing.map((term) => <span key={term}>{term}</span>) : 'All selected terms are present.'}</div></div>
                  </div>}
                </div>}
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
