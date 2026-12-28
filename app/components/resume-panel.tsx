'use client';
import './matcher.css';
import { ResumeFeedback } from './resume-feedback';

import { useEffect, useRef, useState } from 'react';
import {
  ChartNoAxesColumn, ChevronDown, Eye, Files, ShieldCheck, Upload, ArrowRight, Bookmark, BriefcaseBusiness, Check, Clock, Copy,
  Download, ExternalLink, FileCode2, FileText, Lock, Palette, Play, Plus, RotateCcw, MessageSquare, Trash2, X,
} from 'lucide-react';
import { latexToPlainText } from '@/lib/latex';
import type { DiffLine } from '@/lib/latex';
import {
  ACCENT_PRESETS, DEFAULT_RESUME_STYLE, normalizeEntryLayout, parseInlineBold, parseRenderedLatex,
  ensureSelectedKeywordsIncluded, parseResumeTextFallback, planSkillPlacements, renderResumeLatex, structuredResumeToPlainText,
} from '@/lib/resume-document';
import type { ResumeFontFamily, ResumeHeaderAlign, ResumeSize, ResumeSpacing, ResumeStyle, StructuredResume } from '@/lib/resume-document';
import { downloadResumeDocx, downloadResumePdf, emphasizeEducationMetrics } from '@/lib/resume-export';
import { compareResume, safeFileSlug } from '@/lib/study';
import type { ResumeComparison, ResumeReview } from '@/lib/study';
import { AiAssistantPanel } from './ai-assistant';
import type { AssistantChatMessage, TailoredLatexResponse } from './ai-assistant';
import { ScaledPaperPreview } from './scaled-paper-preview';
import type { RequestReview } from '@/lib/resume-review';
import type { Dispatch, SetStateAction } from 'react';

type MatchSnapshot = {
  id: string;
  at: string;
  roleHint: string;
  percent: number | null;
  matchedCount: number;
  partialCount?: number;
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

export function ResumeLivePreview({
  data,
  style,
  paperMode = false,
}: {
  data: StructuredResume;
  style: ResumeStyle;
  paperMode?: boolean;
}) {
  const compact = style.spacing === 'compact';
  const linkColor = style.linkColor ?? style.accentColor;
  const fontStack = style.fontFamily === 'sans'
    ? 'Inter, "Segoe UI", Arial, sans-serif'
    : 'Georgia, "Times New Roman", serif';
  const paperW = style.pageSize === 'letter' ? 816 : 794;
  const paperH = style.pageSize === 'letter' ? 1056 : 1123;
  const ptToPx = 4 / 3;
  const padX = Math.round((style.marginX ?? 43.2) * ptToPx);
  const padTop = Math.round((style.marginTop ?? 28.2) * ptToPx * (compact ? 0.9 : 1));
  const padBottom = compact ? 30 : 38;
  const basePt = style.fontSize === '9pt' ? 9 : style.fontSize === '11pt' ? 11 : 10;
  const fontPx = Number((basePt * (compact ? 0.94 : 0.996) * ptToPx).toFixed(2));
  const leftContacts = data.contacts.filter((_, i) => i % 2 === 0);
  const rightContacts = data.contacts.filter((_, i) => i % 2 === 1);
  const contactRows = Math.max(leftContacts.length, rightContacts.length);

  return (
    <div
      className={paperMode ? 'cv-preview-sheet paper-mode' : 'cv-preview-sheet'}
      style={{
        fontFamily: fontStack,
        fontSize: `${fontPx}px`,
        padding: `${padTop}px ${padX}px ${padBottom}px`,
        lineHeight: compact ? 1.2 : 1.3,
        ...(paperMode ? { width: `${paperW}px`, minHeight: `${paperH}px` } : {}),
      }}
    >
      <div
        className="cv-preview-name"
        style={{
          color: style.accentColor,
          textAlign: style.headerAlign,
          fontSize: `${Math.round(24.8 * (compact ? 0.96 : 1) * ptToPx)}px`,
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
        <div key={sIdx} className="cv-preview-section" style={{ marginTop: compact ? '9px' : '13px' }}>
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
              const isEducationEntry = /education|academic/i.test(section.heading) || Boolean(entry.location && entry.subtitle);
              return (
              <div key={eIdx} className="cv-preview-entry" style={{ marginTop: compact ? '3px' : '6px' }}>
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
                    {isEducationEntry ? entry.location : entry.date}
                  </span>
                </div>
                {entry.subtitle && (
                  <div className="cv-preview-entry-sub" style={{ fontStyle: isEducationEntry ? 'normal' : 'italic' }}>
                    <span>
                      {isEducationEntry ? renderRichText(emphasizeEducationMetrics(entry.subtitle)) : entry.subtitle}
                    </span>
                    {isEducationEntry && entry.date && <span className="cv-right">{entry.date}</span>}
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
  requestReview, saveVersion, versionRef,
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
  historyControls,
  ragEnabled,
  onToggleRag,
  onAssistantSend,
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
  historyControls: React.ReactNode;
  requestReview: RequestReview;
  saveVersion: () => void;
  versionRef: React.RefObject<number>;
  ragEnabled: boolean;
  onToggleRag: () => void;
  onAssistantSend: (text: string) => void;
  onAssistantClear: () => void;
}) {
  const resumeInput = useRef<HTMLInputElement>(null);
  const texInput = useRef<HTMLInputElement>(null);
  const texAreaRef = useRef<HTMLTextAreaElement>(null);
  const texGutterRef = useRef<HTMLDivElement>(null);
  const [previewOnly, setPreviewOnly] = useState(false);
  const [leftTab, setLeftTab] = useState<'inputs' | 'match' | 'code' | 'agent'>('inputs');
  const [match, setMatch] = useState<ResumeComparison | null>(null);
  const [matchId,setMatchId] = useState('');
  const [history, setHistory] = useState<MatchSnapshot[]>([]);
  const [review, setReview] = useState<ResumeReview | null>(null);
  const [reviewId,setReviewId] = useState('');
  const resultsRef = useRef<HTMLDivElement>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState('');

  // LaTeX tailor & styling local UI state
  const [texError, setTexError] = useState('');
  const [selectedKeywords, setSelectedKeywords] = useState<string[]>([]);
  const [customKeyword, setCustomKeyword] = useState('');
  const [tailoring, setTailoring] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'docx' | null>(null);
  const [tailorError, setTailorError] = useState('');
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
    setShowDiff(false);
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

  useEffect(() => {
    if (matchId || reviewId || reviewError) {
      resultsRef.current?.scrollTo(0, 0);
      resultsRef.current?.focus();
    }
  }, [matchId, reviewId, reviewError]);

  function runCompare() {
    if (!canCompare) return;
    setPreviewOnly(false);
    const result = compareResume(effectiveResumeText, description);
    setMatch(result);
    setMatchId(crypto.randomUUID());
    setReview(null);
    setReviewError('');
    setTailored(null);
    setTailorError('');
    setSelectedKeywords([]);
    setLeftTab('match');
    setShowDiff(false);

    const roleHint = description.trim().split(/\r?\n/)[0]?.slice(0, 60) || 'Job description';
    const snapshot: MatchSnapshot = {
      id: crypto.randomUUID(),
      at: new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      roleHint,
      percent: result.percent,
      matchedCount: result.matched.length,
      partialCount: result.partial.length,
      missingCount: result.missing.length,
    };
    const nextHistory = [snapshot, ...history].slice(0, 5);
    setHistory(nextHistory);
    writeStorage(MATCH_HISTORY_KEY, nextHistory);
  }

  async function runAiReview() {
    if (reviewing || !canCompare) return;
    setPreviewOnly(false);
    if (!match) {
      setMatch(compareResume(effectiveResumeText, description));
      setMatchId(crypto.randomUUID());
    }
    setReviewing(true);
    setReviewError('');
    setLeftTab('match');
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
      setReviewId(crypto.randomUUID());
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
    const revision = versionRef.current;
    const choices = selectedKeywords.flatMap(keyword => {
      const group = planSkillPlacements(existingSkillCategories, [keyword])[0];
      if (!group || group.skipped) return [];
      const row = tailored?.resumeData?.sections.find(s => s.kind === 'skills')?.skills.find(r => r.category === group.category);
      const before = row?.items ?? effectiveResumeText.split(/\r?\n/).map(line => line.replace(/^[•*-]\s*/, ''))
        .find(line => line.toLowerCase().startsWith(group.category.toLowerCase() + ':'))?.split(':').slice(1).join(':').trim();
      return [{keyword, label: group.category, before: before || 'Not listed', after: [before,group.items[0]].filter(Boolean).join(', ')}];
    });
    if (!choices.length) { setTailorError('Select a recognized skill to add.'); return; }
    const accepted = await requestReview(choices, 'Confirm only skills you actually have. Each row previews one addition. Accepted skills will be combined in your CV.');
    if (!accepted.length) return;
    const confirmed = accepted.map(i => choices[i].keyword);
    setTailoring(true);
    setTailorError('');
    const mode = tailored?.mode ?? (texSource.trim() ? 'preserve' : 'template');
    const source = mode === 'preserve' ? (tailored?.latex ?? texSource) : resume;
    const useUploadedPdf = mode === 'template' && Boolean(resumeName) && !resumeEdited;
    async function generate(): Promise<Omit<TailoredLatexResponse, 'afterPercent'>> {
      if (tailored?.mode === 'template' && tailored.resumeData) {
        const result = ensureSelectedKeywordsIncluded(tailored.resumeData, confirmed);
        if (!result.addedKeywords.length) throw new Error('No new skills to add.');
        return {
          ...tailored, resumeData: result.resumeData, style,
          latex: renderResumeLatex(result.resumeData, style),
          addedKeywords: [...new Set([...(tailored.addedKeywords ?? []), ...result.addedKeywords])],
          changesSummary: result.addedKeywords.map(skill => 'Added ' + skill),
          warnings: [], diff: [], readDirectlyFromPdf: false,
        };
      }
      const response = await fetch('/api/resume/latex', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          source,
          mode,
          selectedKeywords: confirmed,
          skillsConfirmed: true,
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
      return response.json();
    }
    try {
      const data = await generate();
      if (revision !== versionRef.current) throw new Error('The CV changed during generation. Please review the current version and retry.');
      saveVersion();
      setSelectedKeywords(confirmed);
      if (data.readDirectlyFromPdf && data.style) {
        setStyle(data.style);
      }
      const plainAfter = data.resumeData ? structuredResumeToPlainText(data.resumeData) : latexToPlainText(data.latex);
      const afterMatch = description.trim() ? compareResume(plainAfter, description) : null;
      setTailored({ ...data, skillFeedbackId:crypto.randomUUID(), afterPercent: afterMatch?.percent ?? null });
      const suggested = description.trim().split(/\r?\n/)[0]?.replace(/^job\s*title\s*:\s*/i, '').trim().slice(0, 70);
      if (!tailored) setCvFileName(suggested ? `${suggested} - CV` : 'tailored-resume');
      setSavedHistory(false);
      setTexDirty(false);
      setTexRunNotice('');
      if (data.resumeData) {
        setShowDiff(false);
      } else if (data.diff.length) {
        setShowDiff(true);
      } else {
        setLeftTab('code');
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

  const allSelectableMissing = match ? [...new Set([...match.missing.flatMap(term => term.split(' or ')), ...selectedKeywords])] : selectedKeywords;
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
  const texLineCount = Math.max(1, texDraft.split('\n').length);
  const slug = safeFileSlug(cvFileName, 'tailored-resume');
  const diffNode = showDiff && tailored?.diff.length ? (
    <pre className="latex-diff studio-diff">
      {changedLines === 0 ? (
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
  ) : (tailored && !tailored.resumeData ? (
    <pre className="code-block latex-code studio-raw-tex"><code>{currentLatex}</code></pre>
  ) : undefined);

  const reviewDetails = review && (
    <details className="matcher-fold" open key={reviewId}>
      <summary><FileText size={17} /> Gemini resume review <ChevronDown size={17} /></summary>
      <div className="ai-review" aria-live="polite">
        <p className="review-summary">{review.summary}</p>
        <ResumeFeedback key={reviewId} kind="match" context="review" id={reviewId} />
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
    </details>
  );

  const editingInputs = leftTab === 'inputs' && !previewOnly;
  const imports = (
    <div className="matcher-imports">
      <button type="button" className="ov-bar-btn" disabled={loading} onClick={() => resumeInput.current?.click()}>
        <Upload size={16} /> {loading ? 'Reading PDF…' : resumeName ? 'Replace PDF' : 'Import PDF'}
      </button>
      <button
        type="button"
        className={texSource ? 'ov-bar-btn active' : 'ov-bar-btn'}
        onClick={() => texInput.current?.click()}
      >
        <FileCode2 size={16} /> {texName ? 'Replace .tex' : 'Import .tex'}
      </button>
    </div>
  );

  return (
    <section className="matcher-studio-card resume-studio" aria-label="Resume matcher" data-tab={leftTab}>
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
      <header className="matcher-toolbar">
        <div className="matcher-toolbar-primary">
          <div className="matcher-toolbar-left">
            <div className="overleaf-mode-switch" role="tablist" aria-label="Resume matcher panel">
              <button
                type="button"
                role="tab"
                aria-selected={leftTab === 'inputs'}
                className={leftTab === 'inputs' ? 'ov-mode active' : 'ov-mode'}
                onClick={() => { setPreviewOnly(false); setLeftTab('inputs'); }}
              >
                <Files size={16} /> Inputs
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={leftTab === 'match'}
                className={leftTab === 'match' ? 'ov-mode active' : 'ov-mode'}
                onClick={() => { setPreviewOnly(false); setLeftTab('match'); }}
              >
                <ChartNoAxesColumn size={16} /> Match
              </button>
              {tailored && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={leftTab === 'code'}
                  className={leftTab === 'code' ? 'ov-mode active' : 'ov-mode'}
                  onClick={() => { setPreviewOnly(false); setLeftTab('code'); }}
                >
                  <FileCode2 size={16} /> Code{texDirty ? ' •' : ''}
                </button>
              )}
              <button
                type="button"
                role="tab"
                aria-selected={leftTab === 'agent'}
                className={leftTab === 'agent' ? 'ov-mode active' : 'ov-mode'}
                onClick={() => { setPreviewOnly(false); setLeftTab('agent'); }}
              >
                <MessageSquare size={16} /> Assistant
              </button>
            </div>
            {match?.percent !== null && match?.percent !== undefined && (
              <span className="ov-page-pill match-pill">
                {tailored?.afterPercent !== null && tailored?.afterPercent !== undefined
                  ? `${match.percent}% → ${tailored.afterPercent}%`
                  : `${match.percent}% match`}
              </span>
            )}
            {texSource && !match && <span className="ov-page-pill">Exact .tex locked</span>}
          </div>

          <div className="matcher-actions">
            {editingInputs && (
              <div className="work-actions">
                {texDirty ? 'Recompile before reviewing changes' : historyControls}
              </div>
            )}
            <button type="button" className="sample preview-toggle" aria-pressed={previewOnly} onClick={() => setPreviewOnly(!previewOnly)}>
              <Eye size={16} /> {previewOnly ? 'Back to matcher' : 'Preview'}
            </button>
            <div className="matcher-run">
              <button
                type="button"
                className="ov-bar-btn"
                disabled={!canCompare || loading || reviewing}
                onClick={() => void runAiReview()}
              >
                <FileText size={16} /> {reviewing ? 'Reviewing…' : 'AI review'}
              </button>
              <button type="button" className="primary" disabled={!canCompare || loading} onClick={runCompare}>
                Compare <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </div>

        {!editingInputs && (
          <div className="matcher-toolbar-secondary">
            {imports}
            <div className="matcher-meta-actions">
              {tailored && (
                <input
                  id="cv-file-name"
                  type="text"
                  className="studio-name-input"
                  aria-label="CV file name"
                  title={cvFileName || 'CV file name'}
                  maxLength={140}
                  placeholder="File name…"
                  value={cvFileName}
                  onChange={(event) => {
                    setCvFileName(event.target.value);
                    setSavedHistory(false);
                  }}
                />
              )}
              <div className="work-actions">
                {texDirty ? <span className="matcher-dirty-hint">Recompile before reviewing</span> : historyControls}
              </div>
            </div>
          </div>
        )}
      </header>
      {tailorError && <p role="alert" className="error">{tailorError}</p>}
      <div className={previewOnly ? 'overleaf-split preview-only' : 'overleaf-split'}>
        <div className="overleaf-left">
          {leftTab === 'inputs' ? (
            <div className="matcher-pages">
              <div className="matcher-input-card">
                <div className="matcher-input-head">
                  <label htmlFor="resume"><FileText size={21} /> Your resume</label>
                  {editingInputs && imports}
                </div>
                {texSource && (
                  <div className="tex-lock-banner">
                    <span><Lock size={13} /> Layout locked from <strong>{texName}</strong></span>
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
                    <a className="source-link" href="/api/resume?pdf">Saved PDF</a>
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
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
                <textarea
                  id="resume"
                  placeholder="Import a PDF or .tex file above, or paste your resume here. Pasted text is saved locally."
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

              <div className="matcher-input-card">
                <div className="matcher-input-head">
                  <label htmlFor="job"><BriefcaseBusiness size={21} /> Job description</label>
                  <small>{description.length ? `${description.length} chars` : 'Paste the job posting'}</small>
                </div>
                <textarea
                  id="job"
                  placeholder="Paste the role, required skills, and nice-to-have sections…"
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
          ) : leftTab === 'match' ? (
            <div key={matchId} ref={resultsRef} tabIndex={-1} className="matcher-left-scroll">
              {reviewError && <p role="alert" className="error">{reviewError}</p>}


              {!match && !review && (
                <div className="matcher-empty-box">
                  <BriefcaseBusiness size={26} strokeWidth={1.5} />
                  <h4>Ready to compare</h4>
                  <p>Paste your resume and job description in <strong>Inputs</strong>, then select <strong>Compare</strong>.</p>
                  <div className="resume-submit-row">
                    <button type="button" className="sample inline-btn" onClick={() => setLeftTab('inputs')}>
                      Go to Inputs
                    </button>
                    {canCompare && (
                      <button type="button" className="primary" onClick={runCompare}>
                        Compare now <ArrowRight size={15} />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {match && (
                <div className="match matcher-match-box" aria-live="polite">
                  {match.percent === null ? (
                    <>
                      <p>Add specific skills to the job description to calculate a score.</p>
                      <ResumeFeedback key={matchId} kind="match" id={matchId} context="unscored" />
                      {reviewDetails}
                    </>
                  ) : (
                    <>
                      <div className="match-header">
                        <h3>Skill coverage <strong>{match.percent}%</strong></h3>
                        <div className="progress-track" role="progressbar" aria-label="Weighted skill match" aria-valuenow={match.percent} aria-valuemin={0} aria-valuemax={100}>
                          <div className="progress-fill" style={{ width: `${match.percent}%` }} />
                        </div>
                        <p>{match.earned} of {match.possible} points · Required skills earn 2 points, preferred skills 1. Related evidence earns half credit.</p>
                        <details className="score-ledger">
                          <summary>How was this calculated?</summary>
                          <p>Required skills earn 2 points and preferred skills earn 1. A full match earns all points, a partial match earns half and a missing skill earns zero. The percentage is rounded to the nearest whole number.</p>
                          <p>Unlabeled skills default to required. One listed alternative is enough. Only recognized terms count. Review years of experience, qualifications and seniority separately.</p>
                          <ul>
                            {match.breakdown.map(row => (
                              <li key={row.skill}>
                                <div><b>{row.skill}</b><small>{row.priority} · {row.status}{row.evidence && <> · found “{row.evidence}”</>}</small></div>
                                <span>{row.points} / {row.weight}</span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      </div>
                      {reviewDetails}
                      <section className="matcher-tag-block">
                        <h4>Matched skills ({match.matched.length})</h4>
                        <div className="tags">
                          {match.matched.length ? match.matched.map(term => <span key={term}>{term}</span>) : 'No matching terms found.'}
                        </div>
                      </section>
                      <section className="matcher-tag-block">
                        <h4>Partial matches ({match.partial.length})</h4>
                        <div className="tags related">
                          {match.partial.length ? match.breakdown.filter(row => row.status === 'partial').map(row => (
                            <span key={row.skill}>{row.skill} · related to {row.evidence}</span>
                          )) : 'No partial matches.'}
                        </div>
                      </section>
                      <section className="matcher-tag-block">
                        <h4>Missing skills ({match.missing.length})</h4>
                        {match.requiredMissing.length > 0 && (
                          <div className="tags missing">
                            <strong>Required</strong>
                            {match.requiredMissing.map(term => <span key={term}>{term}</span>)}
                          </div>
                        )}
                        {match.preferredMissing.length > 0 && (
                          <div className="tags preferred">
                            <strong>Preferred</strong>
                            {match.preferredMissing.map(term => <span key={term}>{term}</span>)}
                          </div>
                        )}
                        {!match.missing.length && <p>{match.partial.length ? 'Review partial matches above.' : 'All detected skills are present.'}</p>}
                      </section>
                      <section className="matcher-edits">
                        <h4>Suggested edits</h4>
                        <ul>
                          {match.partial.length > 0 && (
                            <li>Check the related evidence for <strong>{match.partial[0]}</strong>. Name the exact skill only if you used it.</li>
                          )}
                          {match.requiredMissing.length > 0 && (
                            <li>If you have experience with <strong>{match.requiredMissing.slice(0, 3).join(', ')}</strong>, describe where you used it in a project or role.</li>
                          )}
                          {match.matched.length > 0 && (
                            <li>Show the impact of your work with <strong>{match.matched[0]}</strong>. Include a result you can verify, such as time saved or users served.</li>
                          )}
                          {match.preferredMissing.length > 0 && (
                            <li>Check whether your skills section covers <strong>{match.preferredMissing.slice(0, 3).join(', ')}</strong>. Include only tools you have used.</li>
                          )}
                        </ul>
                        <button type="button" className="link-button" onClick={() => setLeftTab('inputs')}>Edit resume <ArrowRight size={14} /></button>
                      </section>

                      <ResumeFeedback key={matchId} kind="match" id={matchId}
                        context={match.percent < 40 ? 'low' : match.percent < 75 ? 'medium' : 'high'} />

                      <details className="matcher-fold" open={Boolean(tailored)}>
                        <summary><FileCode2 size={17} /> Tailor &amp; regenerate CV <ChevronDown size={17} /></summary>
                        <div className="latex-tailor">
                          {!texSource && (
                            <div className="style-toolbar" aria-label="Resume styling options">
                              <div className="style-group">
                                <span className="style-label"><Palette size={12} /></span>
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
                                <select
                                  aria-label="Font family"
                                  value={style.fontFamily}
                                  onChange={(event) => setStyle((prev) => ({ ...prev, fontFamily: event.target.value as ResumeFontFamily }))}
                                >
                                  <option value="serif">Serif</option>
                                  <option value="sans">Sans</option>
                                </select>
                              </label>
                              <label className="font-size-select">
                                <select
                                  aria-label="Font size"
                                  value={style.fontSize}
                                  onChange={(event) => setStyle((prev) => ({ ...prev, fontSize: event.target.value as ResumeSize }))}
                                >
                                  <option value="9pt">9pt</option>
                                  <option value="10pt">10pt</option>
                                  <option value="11pt">11pt</option>
                                </select>
                              </label>
                              <label className="font-size-select">
                                <select
                                  aria-label="Header alignment"
                                  value={style.headerAlign}
                                  onChange={(event) => setStyle((prev) => ({ ...prev, headerAlign: event.target.value as ResumeHeaderAlign }))}
                                >
                                  <option value="left">Left</option>
                                  <option value="center">Center</option>
                                </select>
                              </label>
                              <label className="font-size-select">
                                <select
                                  aria-label="Spacing"
                                  value={style.spacing}
                                  onChange={(event) => setStyle((prev) => ({ ...prev, spacing: event.target.value as ResumeSpacing }))}
                                >
                                  <option value="compact">Compact</option>
                                  <option value="normal">Normal</option>
                                </select>
                              </label>
                            </div>
                          )}

                          <p className="latex-instruction">Pick skills you genuinely know:</p>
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
                                placeholder="Add keyword (e.g. Vercel)…"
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
                                <Plus size={13} /> Add
                              </button>
                            </div>
                            <div className="kw-bulk-actions">
                              {selectedKeywords.length > 0 && (
                                <button type="button" className="link-button" onClick={() => setSelectedKeywords([])}>
                                  Clear
                                </button>
                              )}
                            </div>
                          </div>

                          {plannedPlacements.length > 0 && (
                            <div className="placement-plan" aria-live="polite">
                              <strong>Planned Skills placement:</strong>
                              <ul>
                                {plannedPlacements.map((group) => (
                                  <li key={group.category} className={group.skipped ? 'skipped' : undefined}>
                                    <span className="plan-cat">
                                      {group.category}
                                      {group.isNewCategory && <em className="new-cat-pill">+ New</em>}
                                    </span>
                                    <span className="plan-items">{group.items.join(', ')}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          <button
                            type="button"
                            className="overleaf-recompile-btn matcher-regen-btn"
                            disabled={texDirty || tailoring || !selectedKeywords.length}
                            onClick={() => void regenerateLatex()}
                          >
                            <FileCode2 size={14} />
                            {tailoring ? 'Regenerating CV…' : `Regenerate CV (${selectedKeywords.length} selected)`}
                          </button>

                          {tailored && (
                            <div className="matcher-tailor-summary">
                              {tailored.skillFeedbackId && <ResumeFeedback key={tailored.skillFeedbackId} kind="edit" context="skills" id={tailored.skillFeedbackId} />}
                              {tailored.readDirectlyFromPdf && <span className="mode-pill generated">Style matched from PDF</span>}
                              {tailored.preambleLocked && <span className="mode-pill generated">Preamble locked</span>}
                              {tailored.addedKeywords && tailored.addedKeywords.length > 0 && (
                                <p className="notice">Added: <strong>{tailored.addedKeywords.join(', ')}</strong></p>
                              )}
                              {tailored.warnings.map((warning, idx) => (
                                <p key={idx} className="notice">{warning}</p>
                              ))}
                              {tailored.changesSummary.length > 0 && (
                                <ul className="md-list latex-summary">
                                  {tailored.changesSummary.map((item, idx) => <li key={idx}>{item}</li>)}
                                </ul>
                              )}
                            </div>
                          )}
                        </div>
                      </details>
                    </>
                  )}
                </div>
              )}

              {!match && reviewDetails}
              {history.length > 0 && (
                <details className="matcher-fold">
                  <summary><Clock size={17} /> Recent comparisons <ChevronDown size={17} /></summary>
                  <div className="match-history-header">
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
                        <span>{item.percent ?? '—'}% · {item.matchedCount} hit / {item.partialCount !== undefined && <>{item.partialCount} partial / </>}{item.missingCount} gap · {item.at}</span>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          ) : leftTab === 'code' && tailored ? (
            <>
              <div className="overleaf-format-bar">
                <button
                  type="button"
                  className="overleaf-recompile-btn"
                  onClick={runLatexDraft}
                >
                  <Play size={12} fill="currentColor" /> Run &amp; preview
                </button>
                <span className={texDirty ? 'tex-status dirty' : 'tex-status'}>
                  {texDirty ? 'Modified' : 'Synced'}
                </span>
                {texDirty && (
                  <button
                    type="button"
                    className="ov-tool-btn"
                    title="Reset to last synced LaTeX"
                    aria-label="Reset LaTeX editor"
                    onClick={() => {
                      setTexDraft(currentLatex);
                      setTexDirty(false);
                      setTexRunNotice('');
                    }}
                  >
                    <RotateCcw size={13} />
                  </button>
                )}
                {texRunNotice && <small className="ov-inline-note">{texRunNotice}</small>}
              </div>
              <div className="overleaf-code-area">
                <div className="overleaf-gutter" ref={texGutterRef} aria-hidden="true">
                  {Array.from({ length: texLineCount }, (_, idx) => (
                    <span key={idx}>{idx + 1}</span>
                  ))}
                </div>
                <textarea
                  ref={texAreaRef}
                  className="overleaf-textarea"
                  aria-label="Editable LaTeX code"
                  spellCheck={false}
                  wrap="off"
                  value={texDraft}
                  onScroll={(event) => {
                    if (texGutterRef.current) texGutterRef.current.scrollTop = event.currentTarget.scrollTop;
                  }}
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
              </div>
            </>
          ) : (
            <div className="overleaf-agent-wrap">
              <AiAssistantPanel
                icon={MessageSquare}
                messages={assistantMessages}
                busy={assistantBusy || texDirty}
                hasCv={Boolean(tailored || resume.trim() || texSource.trim())}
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

        {/* RIGHT PANE: Shared Scaled Paper Preview & Export Bar */}
        <ScaledPaperPreview
          resumeData={tailored?.resumeData}
          style={style}
          busy={assistantBusy || tailoring}
          busyLabel={tailoring ? 'Regenerating tailored CV…' : 'Agent updating preview…'}
          overrideContent={diffNode}
          barLeft={tailored ? (
            <>
              <button
                type="button"
                className="ov-bar-btn"
                disabled={!!exporting}
                onClick={() => void exportFile('pdf')}
              >
                <FileText size={12} /> {exporting === 'pdf' ? 'PDF…' : 'PDF'}
              </button>
              <button
                type="button"
                className="ov-bar-btn"
                disabled={!!exporting}
                onClick={() => void exportFile('docx')}
              >
                <Download size={12} /> {exporting === 'docx' ? 'DOCX…' : 'DOCX'}
              </button>
              <button type="button" className="ov-bar-btn" onClick={() => downloadTex(currentLatex, `${slug}.tex`)}>
                .tex
              </button>
              <button type="button" className="ov-bar-btn" onClick={() => copyLatex(currentLatex)}>
                {copiedTex ? <Check size={12} /> : <Copy size={12} />} {copiedTex ? 'Copied' : 'Copy'}
              </button>
              <button type="button" className="ov-bar-btn" onClick={() => openInOverleaf(currentLatex, `${slug}.tex`)}>
                Overleaf <ExternalLink size={11} />
              </button>
              <button
                type="button"
                className="ov-bar-btn"
                disabled={savingHistory || savedHistory}
                onClick={() => void saveTailoredToHistory()}
              >
                {savedHistory ? <Check size={12} /> : <Bookmark size={12} />}
                {savedHistory ? 'Saved' : savingHistory ? 'Saving…' : 'Save'}
              </button>
              {tailored.diff.length > 0 && (
                <button
                  type="button"
                  className={showDiff ? 'ov-bar-btn active' : 'ov-bar-btn'}
                  onClick={() => setShowDiff((prev) => !prev)}
                >
                  Diff ({changedLines})
                </button>
              )}
            </>
          ) : (
            <span className="ov-bar-title">{effectiveResumeText.trim() ? "Resume text" : "Resume preview"}</span>
          )}
          emptyNode={effectiveResumeText.trim() ? (
            <article className="matcher-original">{effectiveResumeText}</article>
          ) : (
            <div className="overleaf-empty-preview">
              <FileText size={32} strokeWidth={1.4} />
              <h3>Review your resume</h3>
              <p>Import a PDF or LaTeX file, or paste your resume in Inputs to see its text here.</p>
              <div className="ov-empty-actions">
                <button type="button" className="overleaf-recompile-btn" disabled={loading} onClick={() => resumeInput.current?.click()}>Import PDF</button>
                <button type="button" className="ov-bar-btn" onClick={() => { setPreviewOnly(false); setLeftTab('agent'); }}>
                  <MessageSquare size={14} /> Open assistant
                </button>
              </div>
            </div>
          )}
        />
      </div>
      {editingInputs && (
        <p className="matcher-hint">
          <ShieldCheck size={19} />
          <span>Compare checks skills in your browser. AI review sends your resume and job description to Gemini for detailed feedback.</span>
        </p>
      )}
    </section>
  );
}
