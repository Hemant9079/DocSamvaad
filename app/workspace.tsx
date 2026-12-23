'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowDownToLine, ArrowRight, ArrowUp, BookOpen, BriefcaseBusiness, ChevronRight, CircleHelp,
  FileText, GraduationCap, LibraryBig, Plus, Quote, Sparkles, Trash2, X,
} from 'lucide-react';
import { compareResume, MAX_PDF_BYTES, sourcesFor } from '@/lib/study';
import type { Answer, StudyDocument } from '@/lib/study';
import { sampleFaq, sampleNotes } from '@/lib/samples';

const sections = {
  notes: {
    label: 'Notes chat', icon: BookOpen, title: 'Talk to your notes.',
    description: 'Ask questions about your PDFs and find the pages that support each answer.',
    upload: 'Add notes PDF', empty: 'Add a PDF to ask your first question.',
    sample: sampleNotes,
    questions: ['How does spaced repetition work?', 'What is active recall?', 'How do I practise interleaving?'],
  },
  faq: {
    label: 'College FAQ', icon: GraduationCap, title: 'Find campus answers.',
    description: 'Ask about admissions, campus services, or policies using the college documents you provide.',
    upload: 'Add college PDF', empty: 'Add a handbook or an FAQ PDF to get started.',
    sample: sampleFaq,
    questions: ['What are the library hours?', 'How do I request a transcript?', 'Where can I book a careers appointment?'],
  },
  resume: {
    label: 'Resume matcher', icon: BriefcaseBusiness, title: 'See how your resume fits.',
    description: 'Compare your resume with a job description and see which terms overlap.',
  },
} as const;

type ChatSection = 'notes' | 'faq';
type Section = keyof typeof sections;
type LocalDocument = StudyDocument & { url?: string };
type Turn = { question: string; answer?: Answer };
type ChatState = Record<ChatSection, { documents: LocalDocument[]; turns: Turn[]; question: string }>;
const initialChats: ChatState = {
  notes: { documents: [], turns: [], question: '' },
  faq: { documents: [], turns: [], question: '' },
};

async function readPdf(file: File) {
  if (file.size > MAX_PDF_BYTES) throw new Error('Choose a PDF up to 4 MB.');
  const data = new FormData();
  data.set('pdf', file);
  const response = await fetch('/api/pdf', { method: 'POST', body: data });
  if (response.status === 413) throw new Error('Choose a PDF up to 4 MB.');
  const result = await response.json() as { pages?: string[]; error?: string };
  if (!response.ok || !result.pages) throw new Error(result.error ?? 'Could not read your PDF.');
  return result.pages;
}

async function answerQuestion(question: string, documents: LocalDocument[]): Promise<Answer> {
  const citations = sourcesFor(question, documents);
  if (!citations.length) {
    return { text: 'I could not find a matching passage. Try a term used in your source documents or add another PDF.', citations, mode: 'excerpts' };
  }
  try {
    const response = await fetch('/api/answer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question, sources: citations.map(({ excerpt }) => ({ excerpt })) }),
    });
    if (response.ok) {
      const { text } = await response.json() as { text: string };
      if (text) return { text, citations, mode: 'generated' };
    }
  } catch {
    // Source excerpts stay available when generation is unavailable.
  }
  return { text: 'Here are the most relevant passages I found.', citations, mode: 'excerpts' };
}

function CitationLinks({ text, id }: { text: string; id: string }) {
  return text.split(/(\[\d+\])/).map((part, index) => {
    const reference = /^\[(\d+)\]$/.exec(part);
    return reference ? <a key={index} className="inline-citation" href={'#' + id + '-' + reference[1]}>{reference[1]}</a> : part;
  });
}

export function Workspace() {
  const [section, setSection] = useState<Section>('notes');
  const [chats, setChats] = useState(initialChats);
  const [busy, setBusy] = useState<ChatSection | null>(null);
  const [loading, setLoading] = useState<Section | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Section, string>>>({});
  const [resume, setResume] = useState('');
  const [resumeName, setResumeName] = useState('');
  const [description, setDescription] = useState('');
  const [match, setMatch] = useState<ReturnType<typeof compareResume> | null>(null);
  const uploadedUrls = useRef(new Set<string>());
  const threadEnd = useRef<HTMLDivElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const resumeInput = useRef<HTMLInputElement>(null);
  const current = sections[section];
  const CurrentIcon = current.icon;
  const activeChat = section === 'resume' ? null : chats[section];
  const chatMode = section === 'resume' ? null : sections[section];
  const turnCount = activeChat?.turns.length ?? 0;

  useEffect(() => {
    const urls = uploadedUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  useEffect(() => {
    if (turnCount) threadEnd.current?.scrollIntoView({ block: 'nearest' });
  }, [turnCount]);

  function updateChat(key: ChatSection, update: (previous: ChatState[ChatSection]) => ChatState[ChatSection]) {
    setChats((previous) => ({ ...previous, [key]: update(previous[key]) }));
  }

  function setError(key: Section, error?: string) {
    setErrors((previous) => ({ ...previous, [key]: error }));
  }

  async function upload(file: File | undefined, target: Section) {
    if (!file || loading) return;
    setLoading(target);
    setError(target);
    try {
      const pages = await readPdf(file);
      if (target === 'resume') {
        setResume(pages.join('\n').slice(0, 50_000));
        setResumeName(file.name);
        setMatch(null);
      } else {
        const url = URL.createObjectURL(file);
        uploadedUrls.current.add(url);
        const document = { id: crypto.randomUUID(), name: file.name, pages, url };
        updateChat(target, (chat) => ({ ...chat, documents: [...chat.documents, document] }));
      }
    } catch (error) {
      setError(target, error instanceof Error ? error.message : 'Could not read your PDF.');
    } finally {
      setLoading(null);
    }
  }

  function loadSample(target: ChatSection) {
    const sample = sections[target].sample;
    updateChat(target, (chat) => chat.documents.some(({ id }) => id === sample.id) ?
      chat : { ...chat, documents: [...chat.documents, sample] });
  }

  async function ask(target: ChatSection, question: string) {
    const value = question.trim();
    const { documents } = chats[target];
    if (!value || !documents.length || busy) return;
    setBusy(target);
    updateChat(target, (chat) => ({ ...chat, question: '', turns: [...chat.turns, { question: value }] }));
    try {
      const answer = await answerQuestion(value, documents);
      updateChat(target, (chat) => ({ ...chat, turns: chat.turns.map((turn, index) =>
        index === chat.turns.length - 1 ? { ...turn, answer } : turn) }));
    } finally {
      setBusy(null);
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
        <header className="topbar"><span>Workspace</span><ChevronRight size={15} /><strong>{current.label}</strong></header>
        <div className="main-content">
          <section className="hero" aria-labelledby="workspace-heading">
            <div className="hero-copy">
              <div className="hero-icon"><CurrentIcon size={22} /></div>
              <h1 id="workspace-heading">{current.title}</h1>
              <p>{current.description}</p>
            </div>
            <div className="hero-art" aria-hidden="true"><div className="paper rear" /><div className="paper front"><CurrentIcon size={37} strokeWidth={1.25} /><i /><i /><i /></div><Sparkles className="art-sparkle" size={31} strokeWidth={1.4} /></div>
          </section>

          {section !== 'resume' && activeChat && chatMode ? (
            <div className="workspace-grid">
              <section className="card conversation" aria-labelledby="conversation-title">
                <div className="card-header">
                  <div className="section-title"><Quote size={17} /><h2 id="conversation-title">Conversation</h2></div>
                  {turnCount > 0 && <button className="icon-button" title="Clear conversation" aria-label="Clear conversation" disabled={busy === section}
                    onClick={() => updateChat(section, (chat) => ({ ...chat, turns: [] }))}><Trash2 size={17} /></button>}
                </div>
                <div className="thread" aria-live="polite">
                  {!turnCount && <div className="welcome">
                    <div className="welcome-icon"><Sparkles size={24} /></div>
                    <h3>What would you like to know?</h3>
                    <p>{activeChat.documents.length ? 'Ask a question or try one of these prompts.' : chatMode.empty}</p>
                    <div className="prompts">{chatMode.questions.map((question) => <button key={question}
                      onClick={() => updateChat(section, (chat) => ({ ...chat, question }))}>{question}<ArrowRight size={15} /></button>)}</div>
                  </div>}
                  {activeChat.turns.map(({ question, answer }, index) => {
                    const id = section + '-source-' + index;
                    return <div key={index} className="turn">
                      <div className="user-message">{question}</div>
                      <div className="answer"><div className="answer-heading"><Sparkles size={16} /> DocSamvaad</div>
                        {answer ? <>
                          <p><CitationLinks text={answer.text} id={id} /></p>
                          {answer.citations.map((citation, sourceIndex) => {
                            const document = activeChat.documents.find(({ id }) => id === citation.documentId);
                            return <details className="source" key={sourceIndex} id={id + '-' + (sourceIndex + 1)} open={answer.mode === 'excerpts' || undefined}>
                              <summary><span className="source-number">{sourceIndex + 1}</span><span>{citation.document}</span><span className="page-pill">Page {citation.page}</span></summary>
                              <blockquote>{citation.excerpt}</blockquote>
                              {document?.url && <a className="source-link" href={document.url + '#page=' + citation.page} target="_blank" rel="noreferrer">Open PDF page <ArrowRight size={14} /></a>}
                            </details>;
                          })}
                        </> : <p>Searching your sources…</p>}
                      </div>
                    </div>;
                  })}
                  <div ref={threadEnd} />
                </div>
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
                  {errors[section] && <p className="error" role="alert">{errors[section]}</p>}
                  <div className="document-list">{activeChat.documents.map((document) => <div className="document" key={document.id}>
                    <FileText size={18} /><div><strong title={document.name}>{document.name}</strong><small>{document.pages.length} {document.pages.length === 1 ? 'page' : 'pages'}</small></div>
                    <button className="icon-button" aria-label={'Remove ' + document.name} title="Remove source" onClick={() => {
                      if (document.url) { URL.revokeObjectURL(document.url); uploadedUrls.current.delete(document.url); }
                      updateChat(section, (chat) => ({ ...chat, documents: chat.documents.filter(({ id }) => id !== document.id) }));
                    }}><X size={15} /></button>
                  </div>)}</div>
                  {!activeChat.documents.some(({ id }) => id === chatMode.sample.id) &&
                    <button className="sample" onClick={() => loadSample(section)}><FileText size={16} /> Try a sample document <ArrowRight size={15} /></button>}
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
                    <textarea id="resume" placeholder="Or paste your resume here…" maxLength={50_000} value={resume}
                      onChange={(event) => { setResume(event.target.value); setResumeName(''); setMatch(null); }} />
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
