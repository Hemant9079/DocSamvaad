'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowDownToLine, ArrowRight, Bookmark, BriefcaseBusiness, Check, Clock, Copy,
  Download, ExternalLink, Eye, FileCode2, FileText, Lock, Palette, Play, Plus, RotateCcw, Sparkles, Trash2, X,
} from 'lucide-react';
import { latexToPlainText } from '@/lib/latex';
import type { DiffLine } from '@/lib/latex';
import {
  ACCENT_PRESETS, DEFAULT_RESUME_STYLE, normalizeEntryLayout, parseInlineBold, parseRenderedLatex,
  parseResumeTextFallback, planSkillPlacements, renderResumeLatex, structuredResumeToPlainText,
} from '@/lib/resume-document';
import type { ResumeFontFamily, ResumeHeaderAlign, ResumeSize, ResumeSpacing, ResumeStyle, StructuredResume } from '@/lib/resume-document';
import { downloadResumeDocx, downloadResumePdf } from '@/lib/resume-export';
import { compareResume, safeFileSlug } from '@/lib/study';
import type { ResumeComparison, ResumeReview } from '@/lib/study';
import { AiAssistantPanel } from './ai-assistant';
import type { AssistantChatMessage, TailoredLatexResponse } from './ai-assistant';
import type { Dispatch, SetStateAction } from 'react';

type MatchSnapshot = {
  id: string;
  at: string;
  roleHint: string;
  percent: number | null;
  matchedCount: number;
  missingCount: number;
};

const DRAFT_RESUME_KEY = 'docsamvaad:resume-draft';
const MATCH_HISTORY_KEY = 'docsamvaad:match-history';
const MAX_TEX_BYTES = 100_000;

function renderRichText(text: string) {
  return parseInlineBold(text).map((seg, idx) => (
    seg.bold ? <strong key={idx}>{seg.text}</strong> : <span key={idx}>{seg.text}</span>
  ));
}

function readStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors.
  }
}

function downloadTex(latex: string, filename = 'tailored-resume.tex') {
  const blob = new Blob([latex], { type: 'application/x-tex;charset=utf-8' });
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

function ResumeLivePreview({ data, style }: { data: StructuredResume; style: ResumeStyle }) {
  const compact = style.spacing === 'compact';
  const linkColor = style.linkColor ?? style.accentColor;
  const fontStack = style.fontFamily === 'sans'
    ? 'Inter, "Segoe UI", Arial, sans-serif'
    : 'Georgia, "Times New Roman", serif';
  const leftContacts = data.contacts.filter((_, i) => i % 2 === 0);
  const rightContacts = data.contacts.filter((_, i) => i % 2 === 1);
  const contactRows = Math.max(leftContacts.length, rightContacts.length);

  return (
    <div
      className="cv-preview-sheet"
      style={{
        fontFamily: fontStack,
        fontSize: style.fontSize === '9pt' ? '11.5px' : style.fontSize === '11pt' ? '13.5px' : '12.5px',
        padding: compact ? '26px 38px' : '36px 52px',
        lineHeight: compact ? 1.24 : 1.38,
      }}
    >
      <div
        className="cv-preview-name"
        style={{
          color: style.accentColor,
          textAlign: style.headerAlign,
          fontSize: compact ? '26px' : '30px',
        }}
      >
        {data.name}
      </div>

      {style.headerAlign === 'center' ? (
        <div className="cv-preview-contacts-center">
          {data.contacts.map((c, idx) => (
            <span key={idx}>
              {idx > 0 && ' | '}
              {c.label}:{' '}
              <span style={{ color: linkColor }}>{c.value}</span>
            </span>
          ))}
        </div>
      ) : (
        <div className="cv-preview-contacts-grid">
          {Array.from({ length: contactRows }).map((_, i) => (
            <div key={i} className="cv-preview-contact-row">
              <span>
                {leftContacts[i] && (
                  <>
                    {leftContacts[i].label}:{' '}
                    <span style={{ color: linkColor }}>{leftContacts[i].value}</span>
                  </>
                )}
              </span>
              <span className="cv-right">
                {rightContacts[i] && (
                  <>
                    {rightContacts[i].label}:{' '}
                    <span style={{ color: linkColor }}>{rightContacts[i].value}</span>
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
      )}

      {data.summary && (
        <div className="cv-preview-section" style={{ marginTop: compact ? '10px' : '14px' }}>
          <div className="cv-preview-heading" style={{ color: style.accentColor, borderColor: style.accentColor }}>
            Summary
          </div>
          <p>{renderRichText(data.summary)}</p>
        </div>
      )}

      {data.sections.map((section, sIdx) => (
        <div key={sIdx} className="cv-preview-section" style={{ marginTop: compact ? '10px' : '14px' }}>
          <div className="cv-preview-heading" style={{ color: style.accentColor, borderColor: style.accentColor }}>
            {section.heading}
          </div>
          {section.kind === 'skills' ? (
            <div className="cv-preview-skills">
              {section.skills.map((row, rIdx) => (
                <div key={rIdx} className="cv-preview-skill-row">
                  <span style={{ color: style.accentColor }}>
                    • <strong>{row.category}:</strong>
                  </span>
                  <span>{row.items}</span>
                </div>
              ))}
            </div>
          ) : (
            section.entries.map((rawEntry, eIdx) => {
              const entry = normalizeEntryLayout(rawEntry, section.heading);
              return (
              <div key={eIdx} className="cv-preview-entry" style={{ marginTop: compact ? '3px' : '7px' }}>
                <div className="cv-preview-entry-top">
                  <span>
                    <strong style={{ color: style.accentColor }}>{entry.title}</strong>
                    {entry.links?.map((link, lIdx) => (
                      <span key={lIdx}>
                        {' | '}
                        <span style={{ color: linkColor }}>{link.label}</span>
                      </span>
                    ))}
                  </span>
                  <span className="cv-right">
                    {entry.location && entry.subtitle ? entry.location : entry.date}
                  </span>
                </div>
                {entry.subtitle && (
                  <div className="cv-preview-entry-sub" style={{ fontStyle: entry.location ? 'normal' : 'italic' }}>
                    <span>{entry.subtitle}</span>
                    {entry.location && entry.date && <span className="cv-right">{entry.date}</span>}
                  </div>
                )}
                {(entry.bullets.length > 0 || entry.techStack) && (
                  <ul className="cv-preview-bullets">
                    {entry.bullets.map((bullet, bIdx) => <li key={bIdx}>{renderRichText(bullet)}</li>)}
                    {entry.techStack && (
                      <li><strong>Tech Stack:</strong> {renderRichText(entry.techStack)}</li>
                    )}
                  </ul>
                )}
              </div>
              );
            })
          )}
        </div>
      ))}
    </div>
  );
}

export function ResumePanel({
  resume,
  resumeName,
  loading,
  error,
  notice,
  onResumeChange,
  onUpload,
  onRemoveResume,
  description,
  onDescriptionChange,
  texSource,
  onTexSourceChange,
  texName,
  onTexNameChange,
  style,
  onStyleChange,
  tailored,
  onTailoredChange,
  cvFileName,
  onCvFileNameChange,
  savedHistory,
  onSavedHistoryChange,
  resumeEdited,
  onResumeEditedChange,
  assistantMessages,
  assistantBusy,
  undoCount,
  ragEnabled,
  onToggleRag,
  onAssistantSend,
  onAssistantUndo,
  onAssistantClear,
}: {
  resume: string;
  resumeName: string;
  loading: boolean;
  error?: string;
  notice?: string;
  onResumeChange: (value: string) => void;
  onUpload: (file: File | undefined) => void;
  onRemoveResume: () => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  texSource: string;
  onTexSourceChange: (value: string) => void;
  texName: string;
  onTexNameChange: (value: string) => void;
  style: ResumeStyle;
  onStyleChange: Dispatch<SetStateAction<ResumeStyle>>;
  tailored: TailoredLatexResponse | null;
  onTailoredChange: Dispatch<SetStateAction<TailoredLatexResponse | null>>;
  cvFileName: string;
  onCvFileNameChange: (value: string) => void;
  savedHistory: boolean;
  onSavedHistoryChange: (value: boolean) => void;
  resumeEdited: boolean;
  onResumeEditedChange: (value: boolean) => void;
  assistantMessages: AssistantChatMessage[];
  assistantBusy: boolean;
  undoCount: number;
  ragEnabled: boolean;
  onToggleRag: () => void;
  onAssistantSend: (text: string) => void;
  onAssistantUndo: () => void;
  onAssistantClear: () => void;
}) {
  const resumeInput = useRef<HTMLInputElement>(null);
  const texInput = useRef<HTMLInputElement>(null);
  const [match, setMatch] = useState<ResumeComparison | null>(null);
  const [history, setHistory] = useState<MatchSnapshot[]>([]);
  const [review, setReview] = useState<ResumeReview | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState('');

  // LaTeX tailor & styling local UI state
  const [texError, setTexError] = useState('');
  const [selectedKeywords, setSelectedKeywords] = useState<string[]>([]);
  const [customKeyword, setCustomKeyword] = useState('');
  const [tailoring, setTailoring] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'docx' | null>(null);
  const [tailorError, setTailorError] = useState('');
  const [showPreview, setShowPreview] = useState(true);
  const [showEditor, setShowEditor] = useState(false);
  const [showAi, setShowAi] = useState(true);
  const [showDiff, setShowDiff] = useState(false);
  const [texDraft, setTexDraft] = useState('');
  const [texDirty, setTexDirty] = useState(false);
  const [texRunNotice, setTexRunNotice] = useState('');
  const [copiedTex, setCopiedTex] = useState(false);
  const [savingHistory, setSavingHistory] = useState(false);

  const hydratedRef = useRef(false);

  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    if (!resume) {
      const savedDraft = readStorage<string>(DRAFT_RESUME_KEY, '');
      if (savedDraft) onResumeChange(savedDraft);
    }
    setHistory(readStorage<MatchSnapshot[]>(MATCH_HISTORY_KEY, []));
  }, [resume, onResumeChange]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    if (!resumeName) writeStorage(DRAFT_RESUME_KEY, resume);
  }, [resume, resumeName]);

  const setDescription = onDescriptionChange;
  const setTexSource = onTexSourceChange;
  const setTexName = onTexNameChange;
  const setStyle = onStyleChange;
  const setTailored = onTailoredChange;
  const setCvFileName = onCvFileNameChange;
  const setSavedHistory = onSavedHistoryChange;
  const setResumeEdited = onResumeEditedChange;

  const effectiveResumeText = texSource ? latexToPlainText(texSource) : resume;
  const canCompare = Boolean(effectiveResumeText.trim() && description.trim());

  // Re-render LaTeX immediately when user tweaks color, font, size, alignment, or spacing
  const currentLatex = tailored?.mode === 'template' && tailored.resumeData
    ? renderResumeLatex(tailored.resumeData, style)
    : (tailored?.latex ?? '');

  // Keep the live LaTeX editor synced with AI edits, Undo, and style swatches unless user has unsaved manual edits.
  useEffect(() => {
    if (!texDirty) {
      setTexDraft(currentLatex);
    }
  }, [currentLatex, texDirty]);

  function togglePane(pane: 'preview' | 'editor' | 'ai') {
    const nextPreview = pane === 'preview' ? !showPreview : showPreview;
    const nextEditor = pane === 'editor' ? !showEditor : showEditor;
    const nextAi = pane === 'ai' ? !showAi : showAi;
    if (!nextPreview && !nextEditor && !nextAi) return;
    setShowPreview(nextPreview);
    setShowEditor(nextEditor);
    setShowAi(nextAi);
    setShowDiff(false);
  }

  function applyLayoutPreset(preview: boolean, editor: boolean, ai: boolean) {
    setShowPreview(preview);
    setShowEditor(editor);
    setShowAi(ai);
    setShowDiff(false);
  }

  function runLatexDraft() {
    if (!tailored || !texDraft.trim()) return;
    setTexRunNotice('');
    setTailorError('');
    const parsed = parseRenderedLatex(texDraft, style);
    const nextStyle: ResumeStyle = { ...style, ...parsed.style };
    const nextResumeData = parsed.resumeData
      ?? parseResumeTextFallback(latexToPlainText(texDraft));

    if (parsed.style && Object.keys(parsed.style).length) {
      setStyle(nextStyle);
    }
    const plainAfter = nextResumeData
      ? structuredResumeToPlainText(nextResumeData)
      : latexToPlainText(texDraft);
    const afterMatch = description.trim() ? compareResume(plainAfter, description) : null;

    if (parsed.exact && parsed.resumeData) {
      setTailored((prev) => (prev ? {
        ...prev,
        latex: texDraft,
        resumeData: parsed.resumeData ?? prev.resumeData,
        style: nextStyle,
        mode: 'template',
        afterPercent: afterMatch?.percent ?? prev.afterPercent,
      } : prev));
      setTexDirty(false);
      setTexRunNotice('Updated Visual preview, PDF, and DOCX from your LaTeX.');
    } else if (nextResumeData) {
      setTailored((prev) => (prev ? {
        ...prev,
        latex: texDraft,
        resumeData: nextResumeData,
        afterPercent: afterMatch?.percent ?? prev.afterPercent,
      } : prev));
      setTexDirty(false);
      setTexRunNotice('Best-effort preview updated for custom LaTeX (use Overleaf for full pdflatex compile).');
    } else {
      setTailored((prev) => (prev ? { ...prev, latex: texDraft } : prev));
      setTexDirty(false);
      setTexRunNotice('Saved raw .tex (no structured CV sections detected for preview).');
    }
    setSavedHistory(false);
    if (!showPreview) setShowPreview(true);
  }

  async function importTexFile(file: File | undefined) {
    if (!file) return;
    setTexError('');
    if (file.size > MAX_TEX_BYTES) {
      setTexError('Choose a .tex file up to 100 KB.');
      return;
    }
    try {
      const content = await file.text();
      if (!content.trim()) {
        setTexError('That .tex file is empty.');
        return;
      }
      setTexSource(content);
      setTexName(file.name.slice(0, 120));
      setMatch(null);
      setReview(null);
      setTailored(null);
      setTailorError('');
    } catch {
      setTexError('Could not read the .tex file.');
    }
  }

  function submitMatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCompare) return;
    const result = compareResume(effectiveResumeText, description);
    setMatch(result);
    setReview(null);
    setReviewError('');
    setTailored(null);
    setTailorError('');
    setSelectedKeywords([]);

    const roleHint = description.trim().split(/\r?\n/)[0]?.slice(0, 60) || 'Job description';
    const snapshot: MatchSnapshot = {
      id: crypto.randomUUID(),
      at: new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      roleHint,
      percent: result.percent,
      matchedCount: result.matched.length,
      missingCount: result.missing.length,
    };
    const nextHistory = [snapshot, ...history].slice(0, 5);
    setHistory(nextHistory);
    writeStorage(MATCH_HISTORY_KEY, nextHistory);
  }

  async function runAiReview() {
    if (reviewing || !canCompare) return;
    setReviewing(true);
    setReviewError('');
    try {
      const response = await fetch('/api/resume/review', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resume: effectiveResumeText, description }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not run AI resume review.');
      }
      setReview(await response.json() as ResumeReview);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Could not run AI resume review.');
    } finally {
      setReviewing(false);
    }
  }

  function toggleKeyword(term: string) {
    setSelectedKeywords((prev) => (prev.includes(term) ? prev.filter((item) => item !== term) : [...prev, term]));
  }

  function addCustomKeyword() {
    const cleaned = customKeyword.trim().slice(0, 60);
    if (!cleaned) return;
    setSelectedKeywords((prev) => (prev.includes(cleaned) ? prev : [...prev, cleaned]));
    setCustomKeyword('');
  }

  async function regenerateLatex() {
    if (tailoring || !selectedKeywords.length || !effectiveResumeText.trim()) return;
    setTailoring(true);
    setTailorError('');
    const mode = texSource.trim() ? 'preserve' : 'template';
    const source = mode === 'preserve' ? texSource : resume;
    const useUploadedPdf = mode === 'template' && Boolean(resumeName) && !resumeEdited;
    try {
      const response = await fetch('/api/resume/latex', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          source,
          mode,
          selectedKeywords,
          description,
          fontSize: style.fontSize === '11pt' ? '11pt' : '10pt',
          style,
          useUploadedPdf,
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not regenerate your CV.');
      }
      const data = await response.json() as Omit<TailoredLatexResponse, 'afterPercent'>;
      if (data.readDirectlyFromPdf && data.style) {
        setStyle(data.style);
      }
      const plainAfter = data.resumeData ? structuredResumeToPlainText(data.resumeData) : latexToPlainText(data.latex);
      const afterMatch = description.trim() ? compareResume(plainAfter, description) : null;
      setTailored({ ...data, afterPercent: afterMatch?.percent ?? null });
      const suggested = description.trim().split(/\r?\n/)[0]?.replace(/^job\s*title\s*:\s*/i, '').trim().slice(0, 70);
      setCvFileName(suggested ? `${suggested} - CV` : 'tailored-resume');
      setSavedHistory(false);
      setTexDirty(false);
      setTexRunNotice('');
      if (data.resumeData) {
        setShowPreview(true);
        setShowDiff(false);
      } else if (data.diff.length) {
        setShowDiff(true);
        setShowEditor(false);
      } else {
        setShowEditor(true);
        setShowDiff(false);
      }
    } catch (err) {
      setTailorError(err instanceof Error ? err.message : 'Could not regenerate your CV.');
    } finally {
      setTailoring(false);
    }
  }

  async function ensureStructuredData(): Promise<StructuredResume | null> {
    if (tailored?.resumeData) return tailored.resumeData;
    if (!tailored) return null;
    const response = await fetch('/api/resume/latex', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        source: tailored.latex,
        mode: 'structured',
        description,
        style,
      }),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({})) as { error?: string };
      throw new Error(result.error ?? 'Could not prepare resume for export.');
    }
    const { resumeData } = await response.json() as { resumeData: StructuredResume };
    setTailored((prev) => (prev ? { ...prev, resumeData } : prev));
    return resumeData;
  }

  async function exportFile(format: 'pdf' | 'docx') {
    if (!tailored || exporting) return;
    setExporting(format);
    setTailorError('');
    try {
      const data = await ensureStructuredData();
      if (!data) return;
      if (format === 'pdf') downloadResumePdf(data, style, `${safeFileSlug(cvFileName, 'tailored-resume')}.pdf`);
      else downloadResumeDocx(data, style, `${safeFileSlug(cvFileName, 'tailored-resume')}.docx`);
    } catch (err) {
      setTailorError(err instanceof Error ? err.message : `Could not export ${format.toUpperCase()}.`);
    } finally {
      setExporting(null);
    }
  }

  async function saveTailoredToHistory() {
    if (!tailored || savingHistory) return;
    setSavingHistory(true);
    setTailorError('');
    try {
      const title = cvFileName.trim().slice(0, 140) || 'Tailored CV';
      const response = await fetch('/api/history', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'resume',
          title,
          content: currentLatex,
          metadata: {
            matchBefore: match?.percent ?? null,
            matchAfter: tailored.afterPercent,
            addedKeywords: tailored.addedKeywords ?? selectedKeywords,
            resumeData: tailored.resumeData,
            style,
          },
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not save CV to History.');
      }
      setSavedHistory(true);
    } catch (err) {
      setTailorError(err instanceof Error ? err.message : 'Could not save CV to History.');
    } finally {
      setSavingHistory(false);
    }
  }

  function copyLatex(text: string) {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedTex(true);
      setTimeout(() => setCopiedTex(false), 1800);
    }).catch(() => {});
  }

  const allSelectableMissing = match ? [...new Set([...match.missing, ...selectedKeywords])] : selectedKeywords;
  const existingSkillCategories = (() => {
    const fromTailored = tailored?.resumeData?.sections
      .find((s) => s.kind === 'skills');
    if (fromTailored && fromTailored.kind === 'skills') {
      return fromTailored.skills.map((row) => row.category);
    }
    const found: string[] = [];
    for (const line of effectiveResumeText.split(/\r?\n/)) {
      const m = line.replace(/^[•\-*\s]+/, '').match(/^([A-Za-z][A-Za-z0-9 &/+]{1,36}):\s+.+/);
      if (m && !/^(email|linkedin|github|mobile|phone|job title|tech stack)$/i.test(m[1].trim())) {
        found.push(m[1].trim());
      }
    }
    return found;
  })();
  const plannedPlacements = selectedKeywords.length ? planSkillPlacements(existingSkillCategories, selectedKeywords) : [];
  const changedLines = tailored?.diff.filter((line) => line.type !== 'same').length ?? 0;

  return (
    <form className="card resume-card" onSubmit={submitMatch}>
      <div className="card-header">
        <div className="section-title">
          <BriefcaseBusiness size={17} />
          <h2>Compare resume and job</h2>
        </div>
        <span className="count">{texSource ? 'Exact .tex locked' : 'Weighted match'}</span>
      </div>
      <div className="resume-body">
        <div className="resume-fields">
          <div className="field">
            <label htmlFor="resume">Your resume</label>
            <div className="resume-import-row">
              <input
                type="file"
                accept="application/pdf,.pdf"
                ref={resumeInput}
                hidden
                onChange={(event) => {
                  onUpload(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
              <button
                type="button"
                className="sample inline-btn"
                disabled={loading}
                onClick={() => resumeInput.current?.click()}
              >
                <ArrowDownToLine size={15} />
                {loading ? 'Reading PDF…' : resumeName || 'Import PDF'}
              </button>

              <input
                type="file"
                accept=".tex,text/x-tex,text/plain"
                ref={texInput}
                hidden
                onChange={(event) => {
                  void importTexFile(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
              <button
                type="button"
                className={texSource ? 'sample inline-btn tex-loaded' : 'sample inline-btn'}
                onClick={() => texInput.current?.click()}
              >
                <FileCode2 size={15} />
                {texName || 'Import .tex (Overleaf)'}
              </button>
            </div>

            {texSource && (
              <div className="tex-lock-banner">
                <span><Lock size={13} /> Exact layout locked from <strong>{texName}</strong> (preamble, font size &amp; margins stay untouched)</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Remove imported .tex file"
                  title="Remove .tex file"
                  onClick={() => { setTexSource(''); setTexName(''); setTailored(null); setMatch(null); }}
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {resumeName && !texSource && (
              <div className="resume-actions">
                <a className="source-link" href="/api/resume?pdf">Download saved PDF</a>
                <button
                  type="button"
                  className="icon-button"
                  disabled={loading}
                  aria-label="Remove saved resume"
                  title="Remove saved resume"
                  onClick={() => {
                    onRemoveResume();
                    setMatch(null);
                    setReview(null);
                    setTailored(null);
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            )}

            <textarea
              id="resume"
              placeholder="Or paste your resume text here (saved locally in this browser)…"
              maxLength={50_000}
              value={texSource || resume}
              onChange={(event) => {
                const value = event.target.value;
                if (texSource) setTexSource(value);
                else {
                  onResumeChange(value);
                  if (resumeName) setResumeEdited(true);
                }
                setMatch(null);
                setReview(null);
                setTailored(null);
              }}
            />
            {notice && <p className="notice" role="status">{notice}</p>}
            {texError && <p role="alert" className="error">{texError}</p>}
            {error && <p role="alert" className="error">{error}</p>}
          </div>

          <div className="field">
            <label htmlFor="job">Job description</label>
            <textarea
              id="job"
              placeholder="Paste the role, required skills, and nice-to-have sections (stays in your browser unless you run AI Review or Tailor CV)…"
              maxLength={25_000}
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                setMatch(null);
                setReview(null);
                setTailored(null);
              }}
            />
          </div>
        </div>

        <div className="resume-submit-row">
          <button type="submit" className="primary" disabled={!canCompare || loading}>
            Compare offline <ArrowRight size={17} />
          </button>
          <button
            type="button"
            className="sample inline-btn"
            disabled={!canCompare || loading || reviewing}
            onClick={() => void runAiReview()}
          >
            <Sparkles size={16} /> {reviewing ? 'Reviewing with Gemini…' : 'AI review (uses Gemini)'}
          </button>
        </div>
        <p className="privacy-hint">
          Offline comparison runs 100% in your browser. Tailor missing keywords and export matching <strong>PDF</strong>, <strong>DOCX</strong>, <strong>.tex</strong>, or open in <strong>Overleaf</strong>.
        </p>

        {reviewError && <p role="alert" className="error">{reviewError}</p>}

        {match && (
          <div className="match" aria-live="polite">
            <div className="match-header">
              <h3>{match.percent === null ? 'Add more detail to the job description' : `${match.percent}% weighted skill overlap`}</h3>
              {match.percent !== null && (
                <div className="progress-track" role="progressbar" aria-valuenow={match.percent} aria-valuemin={0} aria-valuemax={100}>
                  <div className="progress-fill" style={{ width: `${match.percent}%` }} />
                </div>
              )}
            </div>
            {match.percent !== null && (
              <>
                <div className="match-columns">
                  <div>
                    <h4>Matched ({match.matched.length})</h4>
                    <div className="tags">
                      {match.matched.length ? match.matched.map((term) => <span key={term}>{term}</span>) : 'No matching terms found.'}
                    </div>
                  </div>
                  <div>
                    <h4>Missing — Must-have first ({match.requiredMissing.length} core, {match.preferredMissing.length} preferred)</h4>
                    <div className="tags missing">
                      {match.requiredMissing.map((term) => <span key={`req-${term}`}>{term}</span>)}
                      {match.preferredMissing.map((term) => <span key={`pref-${term}`} className="preferred">{term} (nice-to-have)</span>)}
                      {!match.missing.length && 'All selected terms are present.'}
                    </div>
                  </div>
                </div>
                {(match.phrasesMatched.length > 0 || match.phrasesMissing.length > 0) && (
                  <div className="phrase-row">
                    <h4>Detected multi-word skills</h4>
                    <div className="tags">
                      {match.phrasesMatched.map((phrase) => <span key={`pm-${phrase}`}>{phrase}</span>)}
                      {match.phrasesMissing.map((phrase) => <span key={`px-${phrase}`} className="phrase-missing">{phrase}</span>)}
                    </div>
                  </div>
                )}

                <div className="latex-tailor">
                  <div className="latex-tailor-header">
                    <div>
                      <h4><FileCode2 size={15} /> Tailor &amp; regenerate CV (PDF, DOCX &amp; LaTeX)</h4>
                      <p className="privacy-hint">
                        {texSource
                          ? 'Exact format mode: only the body between \\begin{document} and \\end{document} is edited — preamble, font size, color & margins stay locked.'
                          : 'Match your original resume look with the color, font, size, alignment & spacing controls below (changes apply instantly to preview, .tex, PDF & DOCX).'}
                      </p>
                    </div>
                  </div>

                  {!texSource && (
                    <div className="style-toolbar" aria-label="Resume styling options">
                      <div className="style-group">
                        <span className="style-label"><Palette size={13} /> Color</span>
                        <div className="swatch-row">
                          {ACCENT_PRESETS.map((preset) => (
                            <button
                              key={preset.value}
                              type="button"
                              title={preset.label}
                              aria-label={preset.label}
                              className={style.accentColor.toUpperCase() === preset.value ? 'color-swatch active' : 'color-swatch'}
                              style={{ backgroundColor: preset.value }}
                              onClick={() => setStyle((prev) => ({ ...prev, accentColor: preset.value, linkColor: preset.value === '#483A92' ? '#2E3092' : preset.value }))}
                            />
                          ))}
                          <input
                            type="color"
                            aria-label="Custom accent color"
                            className="color-picker"
                            value={style.accentColor}
                            onChange={(event) => setStyle((prev) => ({ ...prev, accentColor: event.target.value.toUpperCase(), linkColor: event.target.value.toUpperCase() }))}
                          />
                        </div>
                      </div>
                      <label className="font-size-select">
                        <span>Font</span>
                        <select
                          value={style.fontFamily}
                          onChange={(event) => setStyle((prev) => ({ ...prev, fontFamily: event.target.value as ResumeFontFamily }))}
                        >
                          <option value="serif">Serif (Classic)</option>
                          <option value="sans">Sans (Modern)</option>
                        </select>
                      </label>
                      <label className="font-size-select">
                        <span>Size</span>
                        <select
                          value={style.fontSize}
                          onChange={(event) => setStyle((prev) => ({ ...prev, fontSize: event.target.value as ResumeSize }))}
                        >
                          <option value="9pt">9pt</option>
                          <option value="10pt">10pt</option>
                          <option value="11pt">11pt</option>
                        </select>
                      </label>
                      <label className="font-size-select">
                        <span>Header</span>
                        <select
                          value={style.headerAlign}
                          onChange={(event) => setStyle((prev) => ({ ...prev, headerAlign: event.target.value as ResumeHeaderAlign }))}
                        >
                          <option value="left">Left (2-col)</option>
                          <option value="center">Centered</option>
                        </select>
                      </label>
                      <label className="font-size-select">
                        <span>Spacing</span>
                        <select
                          value={style.spacing}
                          onChange={(event) => setStyle((prev) => ({ ...prev, spacing: event.target.value as ResumeSpacing }))}
                        >
                          <option value="compact">Compact (1 page)</option>
                          <option value="normal">Normal</option>
                        </select>
                      </label>
                    </div>
                  )}

                  <p className="latex-instruction">Select only skills/keywords you genuinely know:</p>
                  <div className="keyword-picker">
                    {allSelectableMissing.map((term) => {
                      const checked = selectedKeywords.includes(term);
                      return (
                        <label key={term} className={checked ? 'kw-chip selected' : 'kw-chip'}>
                          <input type="checkbox" checked={checked} onChange={() => toggleKeyword(term)} />
                          <span>{term}</span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="latex-controls-row">
                    <div className="custom-kw-group">
                      <input
                        type="text"
                        aria-label="Add custom keyword"
                        placeholder="Add another keyword (e.g. Vercel)…"
                        maxLength={60}
                        value={customKeyword}
                        onChange={(event) => setCustomKeyword(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            addCustomKeyword();
                          }
                        }}
                      />
                      <button type="button" className="sample inline-btn" onClick={addCustomKeyword}>
                        <Plus size={14} /> Add
                      </button>
                    </div>
                    <div className="kw-bulk-actions">
                      {match.requiredMissing.length > 0 && (
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => setSelectedKeywords([...new Set([...selectedKeywords, ...match.requiredMissing.slice(0, 8)])])}
                        >
                          Select core missing
                        </button>
                      )}
                      {selectedKeywords.length > 0 && (
                        <button type="button" className="link-button" onClick={() => setSelectedKeywords([])}>
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  {plannedPlacements.length > 0 && (
                    <div className="placement-plan" aria-live="polite">
                      <strong>Planned Skills placement (analyzed before editing):</strong>
                      <ul>
                        {plannedPlacements.map((group) => (
                          <li key={group.category} className={group.skipped ? 'skipped' : undefined}>
                            <span className="plan-cat">
                              {group.category}
                              {group.isNewCategory && <em className="new-cat-pill">+ New row</em>}
                            </span>
                            <span className="plan-items">{group.items.join(', ')}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="resume-submit-row">
                    <button
                      type="button"
                      className="primary"
                      disabled={tailoring || !selectedKeywords.length}
                      onClick={() => void regenerateLatex()}
                    >
                      <FileCode2 size={16} />
                      {tailoring
                        ? 'Regenerating CV…'
                        : `Regenerate CV (${selectedKeywords.length} selected)`}
                    </button>
                  </div>

                  {tailorError && <p role="alert" className="error">{tailorError}</p>}

                  {tailored && (
                    <div className="latex-result">
                      <div className="latex-result-top">
                        <div className="answer-heading">
                          <FileCode2 size={15} /> Updated CV
                          {tailored.preambleLocked && <span className="mode-pill generated">Preamble locked</span>}
                          {tailored.readDirectlyFromPdf && <span className="mode-pill generated">Style matched from PDF</span>}
                          {match.percent !== null && tailored.afterPercent !== null && (
                            <span className="mode-pill generated">{match.percent}% → {tailored.afterPercent}% match</span>
                          )}
                        </div>
                        <div className="latex-export-actions">
                          <button
                            type="button"
                            className="primary"
                            disabled={!!exporting}
                            onClick={() => void exportFile('pdf')}
                          >
                            <FileText size={14} /> {exporting === 'pdf' ? 'Building PDF…' : 'Download PDF'}
                          </button>
                          <button
                            type="button"
                            className="sample inline-btn"
                            disabled={!!exporting}
                            onClick={() => void exportFile('docx')}
                          >
                            <Download size={14} /> {exporting === 'docx' ? 'Building DOCX…' : 'Download DOCX'}
                          </button>
                          <button type="button" className="sample inline-btn" onClick={() => downloadTex(currentLatex, `${safeFileSlug(cvFileName, 'tailored-resume')}.tex`)}>
                            <FileCode2 size={14} /> .tex
                          </button>
                          <button type="button" className="sample inline-btn" onClick={() => copyLatex(currentLatex)}>
                            {copiedTex ? <Check size={14} /> : <Copy size={14} />} {copiedTex ? 'Copied' : 'Copy'}
                          </button>
                          <button type="button" className="sample inline-btn" onClick={() => openInOverleaf(currentLatex, `${safeFileSlug(cvFileName, 'resume')}.tex`)}>
                            Overleaf <ExternalLink size={14} />
                          </button>
                          <button
                            type="button"
                            className="sample inline-btn"
                            disabled={savingHistory || savedHistory}
                            onClick={() => void saveTailoredToHistory()}
                          >
                            {savedHistory ? <Check size={14} /> : <Bookmark size={14} />}
                            {savedHistory ? 'Saved' : savingHistory ? 'Saving…' : 'Save to History'}
                          </button>
                        </div>
                      </div>

                      <div className="cv-rename-row">
                        <label htmlFor="cv-file-name">File / History name</label>
                        <input
                          id="cv-file-name"
                          type="text"
                          maxLength={140}
                          placeholder="e.g. Full Stack Developer - Hemant"
                          value={cvFileName}
                          onChange={(event) => {
                            setCvFileName(event.target.value);
                            setSavedHistory(false);
                          }}
                        />
                        <small>{safeFileSlug(cvFileName, 'tailored-resume')}.pdf / .docx / .tex</small>
                      </div>

                      {tailored.addedKeywords && tailored.addedKeywords.length > 0 && (
                        <p className="notice">
                          Included keywords: <strong>{tailored.addedKeywords.join(', ')}</strong>
                        </p>
                      )}
                      {tailored.warnings.map((warning, idx) => (
                        <p key={idx} className="notice">{warning}</p>
                      ))}

                      {tailored.changesSummary.length > 0 && (
                        <ul className="md-list latex-summary">
                          {tailored.changesSummary.map((item, idx) => <li key={idx}>{item}</li>)}
                        </ul>
                      )}

                      <div className="cv-pane-toolbar">
                        <div className="subtabs" role="group" aria-label="Toggle editor panes">
                          <button
                            type="button"
                            className={showPreview && !showDiff ? 'subtab active' : 'subtab'}
                            aria-pressed={showPreview && !showDiff}
                            onClick={() => togglePane('preview')}
                          >
                            <Eye size={14} /> Visual preview
                          </button>
                          <button
                            type="button"
                            className={showEditor && !showDiff ? 'subtab active' : 'subtab'}
                            aria-pressed={showEditor && !showDiff}
                            onClick={() => togglePane('editor')}
                          >
                            <FileCode2 size={14} /> Live .tex editor{texDirty ? ' •' : ''}
                          </button>
                          <button
                            type="button"
                            className={showAi ? 'subtab active' : 'subtab'}
                            aria-pressed={showAi}
                            onClick={() => togglePane('ai')}
                          >
                            <Sparkles size={14} /> AI Assistant
                          </button>
                          {tailored.diff.length > 0 && (
                            <button
                              type="button"
                              className={showDiff ? 'subtab active' : 'subtab'}
                              aria-pressed={showDiff}
                              onClick={() => setShowDiff((prev) => !prev)}
                            >
                              Line changes ({changedLines})
                            </button>
                          )}
                        </div>
                        <div className="cv-preset-group" aria-label="Layout presets">
                          <button
                            type="button"
                            className={showPreview && !showEditor && showAi && !showDiff ? 'preset-pill active' : 'preset-pill'}
                            onClick={() => applyLayoutPreset(true, false, true)}
                          >
                            Preview + AI
                          </button>
                          <button
                            type="button"
                            className={showPreview && showEditor && !showAi && !showDiff ? 'preset-pill active' : 'preset-pill'}
                            onClick={() => applyLayoutPreset(true, true, false)}
                          >
                            Preview + Editor
                          </button>
                          <button
                            type="button"
                            className={!showPreview && showEditor && showAi && !showDiff ? 'preset-pill active' : 'preset-pill'}
                            onClick={() => applyLayoutPreset(false, true, true)}
                          >
                            Editor + AI
                          </button>
                          <button
                            type="button"
                            className={showPreview && showEditor && showAi && !showDiff ? 'preset-pill active' : 'preset-pill'}
                            onClick={() => applyLayoutPreset(true, true, true)}
                          >
                            All 3
                          </button>
                        </div>
                      </div>

                      {texRunNotice && (
                        <p className="notice" role="status">{texRunNotice}</p>
                      )}

                      {(() => {
                        const paneCount = (showPreview || showDiff ? 1 : 0) + (showEditor && !showDiff ? 1 : 0) + (showAi ? 1 : 0);
                        return (
                          <div className="cv-editor-split" data-panes={Math.max(1, paneCount)}>
                            {showEditor && !showDiff && (
                              <div className="live-tex-pane">
                                <div className="live-tex-header">
                                  <div className="live-tex-title">
                                    <FileCode2 size={14} />
                                    <strong>Live .tex editor</strong>
                                    <span className={texDirty ? 'tex-status dirty' : 'tex-status'}>
                                      {texDirty ? 'Unsaved edits' : 'Synced'}
                                    </span>
                                  </div>
                                  <div className="live-tex-actions">
                                    {texDirty && (
                                      <button
                                        type="button"
                                        className="icon-button"
                                        title="Reset to last synced LaTeX"
                                        aria-label="Reset LaTeX editor"
                                        onClick={() => {
                                          setTexDraft(currentLatex);
                                          setTexDirty(false);
                                          setTexRunNotice('');
                                        }}
                                      >
                                        <RotateCcw size={14} />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="primary live-run-btn"
                                      onClick={runLatexDraft}
                                    >
                                      <Play size={13} /> Run &amp; preview
                                    </button>
                                  </div>
                                </div>
                                <textarea
                                  className="live-tex-textarea"
                                  aria-label="Editable LaTeX code"
                                  spellCheck={false}
                                  value={texDraft}
                                  onChange={(event) => {
                                    setTexDraft(event.target.value);
                                    setTexDirty(true);
                                    setTexRunNotice('');
                                  }}
                                  onKeyDown={(event) => {
                                    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                                      event.preventDefault();
                                      runLatexDraft();
                                    }
                                  }}
                                />
                                <small className="live-tex-hint">Edit text, \textbf{'{...}'}, or \definecolor{'{accent}'}{'{HTML}'}{'{...}'}, then press Run (or Ctrl+Enter).</small>
                              </div>
                            )}

                            {(showPreview || showDiff) && (
                              <div className={assistantBusy ? 'cv-editor-main updating' : 'cv-editor-main'}>
                                {assistantBusy && (
                                  <div className="cv-updating-badge" role="status">
                                    Updating live preview…
                                  </div>
                                )}
                                {showDiff && tailored.diff.length > 0 ? (
                                  <pre className="latex-diff">
                                    {tailored.diff.filter((line) => line.type !== 'same').length === 0 ? (
                                      <div className="diff-line same">No lines changed.</div>
                                    ) : (
                                      tailored.diff.map((line, idx) => (
                                        <div key={idx} className={`diff-line ${line.type}`}>
                                          <span>{line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}</span>
                                          <code>{line.text || ' '}</code>
                                        </div>
                                      ))
                                    )}
                                  </pre>
                                ) : tailored.resumeData ? (
                                  <ResumeLivePreview data={tailored.resumeData} style={style} />
                                ) : (
                                  <pre className="code-block latex-code"><code>{currentLatex}</code></pre>
                                )}
                              </div>
                            )}

                            {showAi && (
                              <AiAssistantPanel
                                messages={assistantMessages}
                                busy={assistantBusy}
                                undoCount={undoCount}
                                hasCv={Boolean(tailored || resume.trim() || texSource.trim())}
                                ragEnabled={ragEnabled}
                                onToggleRag={onToggleRag}
                                onSend={onAssistantSend}
                                onUndo={onAssistantUndo}
                                onClear={onAssistantClear}
                              />
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {review && (
          <div className="ai-review" aria-live="polite">
            <div className="answer-heading"><Sparkles size={16} /> Gemini Resume Review</div>
            <p className="review-summary">{review.summary}</p>
            {review.strengths.length > 0 && (
              <div className="review-block">
                <h4>Strengths</h4>
                <ul className="md-list">{review.strengths.map((item, i) => <li key={i}>{item}</li>)}</ul>
              </div>
            )}
            {review.gaps.length > 0 && (
              <div className="review-block">
                <h4>Priority gaps</h4>
                <div className="gap-list">
                  {review.gaps.map((gap, i) => (
                    <div key={i} className="gap-item">
                      <span className={`priority-badge ${gap.priority}`}>{gap.priority}</span>
                      <div><strong>{gap.item}</strong><p>{gap.advice}</p></div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {review.rewrites.length > 0 && (
              <div className="review-block">
                <h4>Suggested bullet rewrites</h4>
                {review.rewrites.map((rw, i) => (
                  <div key={i} className="rewrite-card">
                    <small>Before: {rw.original}</small>
                    <p><strong>After:</strong> {rw.improved}</p>
                    {rw.reason && <small>{rw.reason}</small>}
                  </div>
                ))}
              </div>
            )}
            {review.interviewQuestions.length > 0 && (
              <div className="review-block">
                <h4>Likely interview questions</h4>
                <ol className="md-list">{review.interviewQuestions.map((q, i) => <li key={i}>{q}</li>)}</ol>
              </div>
            )}
          </div>
        )}

        {!tailored && (
          <div className="assistant-standalone-wrap">
            <AiAssistantPanel
              messages={assistantMessages}
              busy={assistantBusy}
              undoCount={undoCount}
              hasCv={Boolean(resume.trim() || texSource.trim())}
              ragEnabled={ragEnabled}
              onToggleRag={onToggleRag}
              onSend={onAssistantSend}
              onUndo={onAssistantUndo}
              onClear={onAssistantClear}
            />
          </div>
        )}

        {history.length > 0 && (
          <div className="match-history">
            <div className="match-history-header">
              <h4><Clock size={14} /> Recent comparisons (browser only)</h4>
              <button
                type="button"
                className="link-button"
                onClick={() => { setHistory([]); writeStorage(MATCH_HISTORY_KEY, []); }}
              >
                Clear
              </button>
            </div>
            <div className="history-items">
              {history.map((item) => (
                <div key={item.id} className="history-chip">
                  <strong title={item.roleHint}>{item.roleHint}</strong>
                  <span>{item.percent ?? '—'}% · {item.matchedCount} hit / {item.missingCount} gap · {item.at}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </form>
  );
}
