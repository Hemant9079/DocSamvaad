'use client';

import './editor.css';

import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import {
  ChevronDown, Eye, PencilLine, Upload, Bold, Bookmark, Check, Download, ExternalLink, FileCode2,
  FileText, Italic, Play, Redo2, MessageSquare, Undo2,
} from 'lucide-react';
import { latexToPlainText } from '@/lib/latex';
import {
  parseRenderedLatex, parseResumeTextFallback, renderResumeLatex,
} from '@/lib/resume-document';
import type { ResumeStyle, StructuredResume } from '@/lib/resume-document';
import { downloadResumeDocx, downloadResumePdf } from '@/lib/resume-export';
import { safeFileSlug } from '@/lib/study';
import { AiAssistantPanel } from './ai-assistant';
import type { AssistantChatMessage, TailoredLatexResponse } from './ai-assistant';
import { ScaledPaperPreview } from './scaled-paper-preview';

const templates = [
  { name: 'Classic', accentColor: '#24354D', fontFamily: 'serif', headerAlign: 'center', spacing: 'normal' },
  { name: 'Modern', accentColor: '#205D9C', fontFamily: 'sans', headerAlign: 'left', spacing: 'normal' },
  { name: 'Compact', accentColor: '#226450', fontFamily: 'sans', headerAlign: 'left', spacing: 'compact' },
] as const;

const starter: StructuredResume = {
  name: 'Your Name',
  contacts: [{ label: 'Email', value: 'name@example.com' }],
  summary: 'Describe your role, experience and area of expertise.',
  sections: [
    { kind: 'entries', heading: 'Experience', entries: [
      { title: 'Job title', subtitle: 'Company', date: 'Start – End', bullets: ['Describe a contribution and its measurable impact.'] },
    ] },
    { kind: 'skills', heading: 'Skills', skills: [{ category: 'Tools', items: 'List your relevant skills' }] },
    { kind: 'entries', heading: 'Education', entries: [
      { title: 'Degree', subtitle: 'Institution', date: 'Year', bullets: [] },
    ] },
  ],
};

const MAX_TEX_BYTES = 100_000;

function downloadTex(latex: string, filename = 'main.tex') {
  const blob = new Blob([latex], { type: 'application/x-tex;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function openInOverleaf(latex: string, filename = 'main.tex') {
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

export function CvEditorPanel({
  resume,
  resumeName,
  onResumeUploaded,
  style,
  onStyleChange,
  tailored,
  onTailoredChange,
  cvFileName,
  onCvFileNameChange,
  savedHistory,
  onSavedHistoryChange,
  texSource,
  onTexSourceChange,
  onTexNameChange,
  assistantMessages,
  assistantBusy,
  historyControls,
  ragEnabled,
  onToggleRag,
  onAssistantSend,
  onAssistantClear,
}: {
  resume: string;
  resumeName: string;
  onResumeUploaded: (name: string, text: string) => void;
  style: ResumeStyle;
  onStyleChange: Dispatch<SetStateAction<ResumeStyle>>;
  tailored: TailoredLatexResponse | null;
  onTailoredChange: Dispatch<SetStateAction<TailoredLatexResponse | null>>;
  cvFileName: string;
  onCvFileNameChange: (value: string) => void;
  savedHistory: boolean;
  onSavedHistoryChange: (value: boolean) => void;
  texSource: string;
  onTexSourceChange: (value: string) => void;
  onTexNameChange: (value: string) => void;
  assistantMessages: AssistantChatMessage[];
  assistantBusy: boolean;
  historyControls: React.ReactNode;
  ragEnabled: boolean;
  onToggleRag: () => void;
  onAssistantSend: (text: string) => void;
  onAssistantClear: () => void;
}) {
  const pdfInput = useRef<HTMLInputElement>(null);
  const texInput = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const [previewOnly, setPreviewOnly] = useState(false);
  const [leftTab, setLeftTab] = useState<'code' | 'agent'>('code');
  const [draft, setDraft] = useState('');
  const [dirty, setDirty] = useState(false);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const activeLatex = tailored?.mode === 'template' && tailored.resumeData
    ? renderResumeLatex(tailored.resumeData, style)
    : (tailored?.latex || texSource || '');

  // Keep editor draft synced whenever AI Assistant, upload, or undo changes the CV externally.
  useEffect(() => {
    if (!dirty) setDraft(activeLatex);
  }, [activeLatex, dirty]);

  function pushDraft(next: string) {
    onSavedHistoryChange(false);
    setUndoStack((prev) => [...prev.slice(-29), draft]);
    setRedoStack([]);
    setDraft(next);
    setDirty(true);
    setNotice('');
  }

  function handleUndoCode() {
    if (!undoStack.length) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    setRedoStack((stack) => [...stack, draft]);
    setDraft(prev);
    setDirty(true);
  }

  function handleRedoCode() {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((stack) => [...stack, draft]);
    setDraft(next);
    setDirty(true);
  }

  function wrapSelection(command: 'textbf' | 'textit') {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = draft.slice(start, end) || 'text';
    const wrapped = `\\${command}{${selected}}`;
    const next = draft.slice(0, start) + wrapped + draft.slice(end);
    pushDraft(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + command.length + 2, start + command.length + 2 + selected.length);
    });
  }

  function applyAccentColor(hex: string) {
    const upper = hex.toUpperCase();
    onStyleChange((prev) => ({ ...prev, accentColor: upper, linkColor: upper === '#483A92' ? '#2E3092' : upper }));
    if (draft.includes('\\definecolor{accent}{HTML}{')) {
      pushDraft(draft.replace(/\\definecolor\{accent\}\{HTML\}\{[0-9a-fA-F]{6}\}/, `\\definecolor{accent}{HTML}{${upper.slice(1)}}`));
    }
  }

  function recompile(sourceLatex = draft) {
    if (!sourceLatex.trim()) {
      setError('Paste LaTeX code or upload a CV PDF first.');
      return;
    }
    setError('');
    setNotice('');
    const parsed = parseRenderedLatex(sourceLatex, style);
    const nextStyle: ResumeStyle = { ...style, ...parsed.style };
    const fallbackData = parsed.resumeData ?? parseResumeTextFallback(latexToPlainText(sourceLatex));
    if (Object.keys(parsed.style).length) onStyleChange(nextStyle);

    if (parsed.exact && parsed.resumeData) {
      onTailoredChange({
        latex: sourceLatex,
        resumeData: parsed.resumeData,
        style: nextStyle,
        mode: 'template',
        preambleLocked: false,
        changesSummary: [],
        warnings: [],
        diff: [],
        afterPercent: tailored?.afterPercent ?? null,
        addedKeywords: tailored?.addedKeywords,
      });
      setDirty(false);
      setNotice('Recompiled — preview, PDF, and DOCX are up to date.');
    } else if (fallbackData) {
      onTailoredChange({
        latex: sourceLatex,
        resumeData: fallbackData,
        style: nextStyle,
        mode: 'preserve',
        preambleLocked: sourceLatex.includes('\\begin{document}'),
        changesSummary: [],
        warnings: [],
        diff: [],
        afterPercent: tailored?.afterPercent ?? null,
      });
      onTexSourceChange(sourceLatex);
      setDirty(false);
      setNotice('Best-effort preview updated for custom LaTeX (use Overleaf for full pdflatex compile).');
    } else {
      onTailoredChange({
        latex: sourceLatex,
        mode: 'preserve',
        preambleLocked: sourceLatex.includes('\\begin{document}'),
        changesSummary: [],
        warnings: [],
        diff: [],
        afterPercent: null,
      });
      onTexSourceChange(sourceLatex);
      setDirty(false);
      setNotice('Saved LaTeX code. Click Overleaf to compile custom macros with pdflatex.');
    }
    onSavedHistoryChange(false);
  }

  async function convertSourceToLatex(sourceText: string, useUploadedPdf: boolean, label?: string) {
    setAnalyzing(true);
    setError('');
    setNotice('Analyzing original CV layout, colors, margins & links…');
    try {
      const response = await fetch('/api/resume/latex', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          source: sourceText,
          mode: 'structured',
          style,
          useUploadedPdf,
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not analyze your CV.');
      }
      const data = await response.json() as {
        resumeData: StructuredResume;
        style?: ResumeStyle;
        latex?: string;
        changesSummary?: string[];
        readDirectlyFromPdf?: boolean;
      };
      const resolvedStyle = data.style ?? style;
      const generatedLatex = data.latex ?? renderResumeLatex(data.resumeData, resolvedStyle);
      onStyleChange(resolvedStyle);
      onTailoredChange({
        latex: generatedLatex,
        resumeData: data.resumeData,
        style: resolvedStyle,
        mode: 'template',
        preambleLocked: false,
        changesSummary: data.changesSummary ?? [],
        warnings: [],
        diff: [],
        readDirectlyFromPdf: data.readDirectlyFromPdf,
        afterPercent: null,
      });
      if (label) {
        const cleanLabel = label.replace(/\.pdf$/i, '').trim().slice(0, 70);
        if (cleanLabel) onCvFileNameChange(`${cleanLabel} - Edited`);
      }
      setDraft(generatedLatex);
      setDirty(false);
      setUndoStack([]);
      setRedoStack([]);
      onSavedHistoryChange(false);
      setLeftTab('code');
      setNotice(
        data.readDirectlyFromPdf
          ? `Matched original PDF (${resolvedStyle.pageSize?.toUpperCase()}, ${resolvedStyle.accentColor} accent, ${resolvedStyle.fontFamily}). Edit LaTeX or switch to Assistant!`
          : 'Converted saved CV text to editable LaTeX. Edit directly or switch to Assistant!',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not analyze your CV.');
      setNotice('');
    } finally {
      setAnalyzing(false);
    }
  }

  async function handlePdfUpload(file: File | undefined) {
    if (!file || analyzing) return;
    setAnalyzing(true);
    setError('');
    setNotice('Uploading and reading PDF…');
    try {
      const formData = new FormData();
      formData.set('workspace', 'resume');
      formData.set('pdf', file);
      const res = await fetch('/api/pdf', { method: 'POST', body: formData });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error ?? 'Could not read your PDF.');
      }
      const saved = await res.json() as { name: string; text: string };
      onResumeUploaded(saved.name, saved.text);
      await convertSourceToLatex(saved.text, true, saved.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read your PDF.');
      setNotice('');
      setAnalyzing(false);
    }
  }

  async function handleTexImport(file: File | undefined) {
    if (!file) return;
    setError('');
    if (file.size > MAX_TEX_BYTES) {
      setError('Choose a .tex file up to 100 KB.');
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        setError('That .tex file is empty.');
        return;
      }
      onTexNameChange(file.name.slice(0, 120));
      onTexSourceChange(text);
      onCvFileNameChange(file.name.replace(/\.tex$/i, '').slice(0, 70) || 'resume');
      setUndoStack([]);
      setRedoStack([]);
      setDraft(text);
      recompile(text);
    } catch {
      setError('Could not read the .tex file.');
    }
  }

  async function saveToHistory() {
    const content = draft.trim() || activeLatex;
    if (!content || saving) return;
    setSaving(true);
    setError('');
    try {
      const title = cvFileName.trim().slice(0, 140) || 'Edited CV';
      const response = await fetch('/api/history', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'resume',
          title,
          content,
          metadata: {
            resumeData: tailored?.resumeData,
            style,
          },
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not save CV to History.');
      }
      onSavedHistoryChange(true);
      setNotice(`Saved "${title}" to History.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save CV to History.');
    } finally {
      setSaving(false);
    }
  }

  const lineCount = Math.max(1, draft.split('\n').length);
  const slug = safeFileSlug(cvFileName, 'resume');
  const exportLatex = dirty ? draft.trim() : activeLatex;

  return (
    <section className="resume-studio editor-studio-card" aria-labelledby="cv-studio-heading">
      <header className="editor-tools">
        <div className="overleaf-mode-switch" role="tablist" aria-label="Editor or AI Assistant">
          <button
            type="button"
            role="tab"
            aria-selected={leftTab === 'code'}
            className={leftTab === 'code' ? 'ov-mode active' : 'ov-mode'}
            onClick={() => { setPreviewOnly(false); setLeftTab('code'); }}
          >
            <FileCode2 size={16} /> Code
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={leftTab === 'agent'}
            className={leftTab === 'agent' ? 'ov-mode active' : 'ov-mode'}
            onClick={() => { setPreviewOnly(false); setLeftTab('agent'); }}
          >
            <MessageSquare size={14} /> Assistant
          </button>
        </div>
        <button type="button" className="sample preview-toggle" aria-pressed={previewOnly} onClick={() => setPreviewOnly(!previewOnly)}>
          <Eye size={16} /> {previewOnly ? 'Back to editor' : 'Preview'}
        </button>
        <div className="editor-imports">
          <input
            type="file"
            accept="application/pdf,.pdf"
            ref={pdfInput}
            hidden
            onChange={(event) => {
              void handlePdfUpload(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <input
            type="file"
            accept=".tex,text/plain"
            ref={texInput}
            hidden
            onChange={(event) => {
              void handleTexImport(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <button type="button" className="sample inline-btn" disabled={analyzing} onClick={() => pdfInput.current?.click()}>
            <Upload size={16} /> {analyzing ? 'Analyzing CV…' : 'Upload CV PDF'}
          </button>
          <button type="button" className="sample inline-btn" disabled={analyzing} onClick={() => texInput.current?.click()}>
            <FileCode2 size={14} /> Import .tex
          </button>
          {(resumeName || resume.trim()) && (
            <button
              type="button"
              className="sample inline-btn"
              disabled={analyzing}
              onClick={() => void convertSourceToLatex(resume, Boolean(resumeName), resumeName || 'Saved CV')}
            >
              <FileText size={14} /> Convert saved CV
            </button>
          )}
        </div>
        <div className="work-actions">
          {!dirty && historyControls}
          <button
            type="button"
            className="sample inline-btn"
            disabled={!exportLatex || saving || savedHistory || dirty}
            onClick={() => void saveToHistory()}
          >
            {savedHistory ? <Check size={14} /> : <Bookmark size={14} />}
            {savedHistory ? 'Saved' : saving ? 'Saving…' : 'Save'}
          </button>
          <details className="export-menu">
            <summary><Download size={16} /> Export <ChevronDown size={15} /></summary>
            <div>
              <button
                type="button"
                className="sample inline-btn"
                disabled={dirty || !tailored?.resumeData}
                onClick={() => tailored?.resumeData && downloadResumePdf(tailored.resumeData, style, `${slug}.pdf`)}
              >
                <FileText size={14} /> PDF
              </button>
              <button
                type="button"
                className="sample inline-btn"
                disabled={dirty || !tailored?.resumeData}
                onClick={() => tailored?.resumeData && downloadResumeDocx(tailored.resumeData, style, `${slug}.docx`)}
              >
                <Download size={14} /> DOCX
              </button>
              <button
                type="button"
                className="sample inline-btn"
                disabled={!exportLatex}
                onClick={() => downloadTex(exportLatex, `${slug}.tex`)}
              >
                .tex
              </button>
              <button
                type="button"
                className="sample inline-btn"
                disabled={!exportLatex}
                onClick={() => openInOverleaf(exportLatex, `${slug}.tex`)}
              >
                Overleaf <ExternalLink size={13} />
              </button>
            </div>
          </details>
          <button
            type="button"
            className="overleaf-recompile-btn"
            disabled={!draft.trim() || analyzing}
            onClick={() => recompile()}
          >
            <Play size={13} fill="currentColor" /> Recompile
          </button>
        </div>
      </header>
      {(error || notice || dirty) && (
        <div className="cv-studio-banners">
          {error && <p className="error" role="alert">{error}</p>}
          {notice && <p className="notice" role="status">{notice}</p>}
          {dirty && <p className="notice">Recompile before reviewing changes</p>}
        </div>
      )}
      <div className={previewOnly ? 'overleaf-split preview-only' : 'overleaf-split'}>
        <div className="overleaf-left">
          <div className="overleaf-left-header">
            <div className="editor-document">
              <div className="editor-name">
                <input
                  id="studio-file-name"
                  type="text"
                  className="studio-name-input"
                  aria-label="CV file name"
                  title={cvFileName || 'CV file name'}
                  maxLength={140}
                  placeholder="File name…"
                  value={cvFileName}
                  onChange={(event) => {
                    onCvFileNameChange(event.target.value);
                    onSavedHistoryChange(false);
                  }}
                />
                <label htmlFor="studio-file-name"><PencilLine size={15} /></label>
              </div>
              <div className="overleaf-file-tab">
                <FileCode2 size={17} />
                <span id="cv-studio-heading">main.tex</span>
                <span className={dirty ? 'tex-status dirty' : 'tex-status'}>
                  {dirty ? 'Recompile to save' : draft ? 'Up to date' : 'New'}
                </span>
              </div>
            </div>
            {leftTab === 'code' && (
              <div className="overleaf-format-bar">
                <button type="button" className="ov-tool-btn" title="Undo edit" disabled={!undoStack.length} onClick={handleUndoCode}>
                  <Undo2 size={14} />
                </button>
                <button type="button" className="ov-tool-btn" title="Redo edit" disabled={!redoStack.length} onClick={handleRedoCode}>
                  <Redo2 size={14} />
                </button>
                <span className="ov-sep" aria-hidden="true" />
                <button type="button" className="ov-tool-btn" title="Bold selection (\\textbf)" onClick={() => wrapSelection('textbf')}>
                  <Bold size={14} />
                </button>
                <button type="button" className="ov-tool-btn" title="Italic selection (\\textit)" onClick={() => wrapSelection('textit')}>
                  <Italic size={14} />
                </button>
                <span className="ov-sep" aria-hidden="true" />
                <label className="ov-color-label" title="Accent color">
                  <span>Accent</span>
                  <input
                    type="color"
                    value={style.accentColor}
                    onChange={(event) => applyAccentColor(event.target.value)}
                  />
                </label>
              </div>
            )}
          </div>

          {leftTab === 'code' ? (
            <>
              {!draft.trim() && !activeLatex && !analyzing && (
                <div className="cv-starters">
                  <h3>Start with a template</h3>
                  <div>
                    {templates.map(({ name, ...preset }) => (
                      <button key={name} type="button" onClick={() => {
                        const nextStyle = { ...style, ...preset, linkColor: preset.accentColor };
                        const latex = renderResumeLatex(starter, nextStyle);
                        onStyleChange(nextStyle);
                        onTailoredChange({
                          latex, resumeData: starter, style: nextStyle, mode: 'template',
                          preambleLocked: false, changesSummary: [], warnings: [], diff: [], afterPercent: null,
                        });
                        setDirty(false);
                        setDraft(latex);
                        onSavedHistoryChange(false);
                        setNotice('Replace the sample text with your details, then recompile.');
                      }}>
                        <span className="cv-miniature" aria-hidden="true" style={{ color: preset.accentColor, textAlign: preset.headerAlign, fontFamily: preset.fontFamily === 'serif' ? 'Georgia, serif' : 'sans-serif' }}>
                          <b>Your Name</b><i /><i /><i />
                          {preset.spacing === 'compact' && <i />}
                        </span>
                        {name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="overleaf-code-area">
                <div className="overleaf-gutter" ref={gutterRef} aria-hidden="true">
                  {Array.from({ length: lineCount }, (_, idx) => (
                    <span key={idx}>{idx + 1}</span>
                  ))}
                </div>
                <textarea
                  ref={textareaRef}
                  className="overleaf-textarea"
                  aria-label="LaTeX resume code"
                  spellCheck={false}
                  wrap="off"
                  placeholder="Paste LaTeX here…"
                  value={draft}
                  onScroll={(event) => {
                    if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop;
                  }}
                  onChange={(event) => pushDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                      event.preventDefault();
                      recompile();
                    }
                  }}
                />
              </div>
            </>
          ) : (
            <div className="overleaf-agent-wrap">
              <AiAssistantPanel
                icon={MessageSquare}
                messages={assistantMessages}
                busy={assistantBusy || dirty}
                hasCv={Boolean(tailored || draft.trim() || resume.trim())}
                ragEnabled={ragEnabled}
                cvContext={tailored?.resumeData ? {
                  sections: tailored.resumeData.sections.map((s) => s.heading).slice(0, 10),
                  entries: tailored.resumeData.sections.flatMap((s) => (s.kind === 'entries' ? s.entries.map((e) => e.title) : [])).slice(0, 12),
                } : undefined}
                onToggleRag={onToggleRag}
                onSend={onAssistantSend}
                onClear={onAssistantClear}
              />
            </div>
          )}
        </div>

        <ScaledPaperPreview
          resumeData={tailored?.resumeData}
          style={style}
          busy={assistantBusy}
          busyLabel="Assistant updating preview…"
          barLeft={<span className="ov-bar-title">{dirty ? "Preview · recompile to update" : "CV preview"}</span>}
          emptyNode={(
            <div className="overleaf-empty-preview">
              <FileText className="editor-empty-icon" size={44} strokeWidth={1.3} />
              <h3>Preview your CV</h3>
              <p>{draft.trim() ? 'Recompile to preview your latest changes.' : 'Choose a template, import a CV or paste LaTeX in the editor.'}</p>
              <div className="ov-empty-actions">
                <button className="ov-bar-btn" disabled={analyzing} onClick={() => pdfInput.current?.click()}>Upload PDF</button>
                <button className="ov-bar-btn" disabled={analyzing} onClick={() => texInput.current?.click()}>Import .tex</button>
              </div>
            </div>
          )}
        />
      </div>
    </section>
  );
}
