'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowDownToLine, ArrowRight, BriefcaseBusiness, Check, Clock, Copy,
  Download, ExternalLink, FileCode2, Lock, Plus, Sparkles, Trash2, X,
} from 'lucide-react';
import { latexToPlainText } from '@/lib/latex';
import type { DiffLine, LatexFontSize } from '@/lib/latex';
import { compareResume } from '@/lib/study';
import type { ResumeComparison, ResumeReview } from '@/lib/study';

type MatchSnapshot = {
  id: string;
  at: string;
  roleHint: string;
  percent: number | null;
  matchedCount: number;
  missingCount: number;
};

type TailoredLatexResponse = {
  latex: string;
  changesSummary: string[];
  mode: 'preserve' | 'template';
  preambleLocked: boolean;
  warnings: string[];
  diff: DiffLine[];
  afterPercent: number | null;
};

const DRAFT_RESUME_KEY = 'docsamvaad:resume-draft';
const DRAFT_JD_KEY = 'docsamvaad:jd-draft';
const MATCH_HISTORY_KEY = 'docsamvaad:match-history';
const TEX_SOURCE_KEY = 'docsamvaad:resume-tex';
const TEX_NAME_KEY = 'docsamvaad:resume-tex-name';
const MAX_TEX_BYTES = 100_000;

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

function openInOverleaf(latex: string) {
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
  nameInput.value = 'resume.tex';

  form.append(snipInput, nameInput);
  document.body.appendChild(form);
  form.submit();
  form.remove();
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
}: {
  resume: string;
  resumeName: string;
  loading: boolean;
  error?: string;
  notice?: string;
  onResumeChange: (value: string) => void;
  onUpload: (file: File | undefined) => void;
  onRemoveResume: () => void;
}) {
  const resumeInput = useRef<HTMLInputElement>(null);
  const texInput = useRef<HTMLInputElement>(null);
  const [description, setDescription] = useState('');
  const [match, setMatch] = useState<ResumeComparison | null>(null);
  const [history, setHistory] = useState<MatchSnapshot[]>([]);
  const [review, setReview] = useState<ResumeReview | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState('');

  // LaTeX tailor state (browser-only until Regenerate is clicked)
  const [texSource, setTexSource] = useState('');
  const [texName, setTexName] = useState('');
  const [texError, setTexError] = useState('');
  const [selectedKeywords, setSelectedKeywords] = useState<string[]>([]);
  const [customKeyword, setCustomKeyword] = useState('');
  const [fontSize, setFontSize] = useState<LatexFontSize>('10pt');
  const [tailoring, setTailoring] = useState(false);
  const [tailorError, setTailorError] = useState('');
  const [tailored, setTailored] = useState<TailoredLatexResponse | null>(null);
  const [latexView, setLatexView] = useState<'diff' | 'source'>('diff');
  const [copiedTex, setCopiedTex] = useState(false);

  const hydratedRef = useRef(false);

  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    const savedJd = readStorage<string>(DRAFT_JD_KEY, '');
    if (savedJd) setDescription(savedJd);
    if (!resume) {
      const savedDraft = readStorage<string>(DRAFT_RESUME_KEY, '');
      if (savedDraft) onResumeChange(savedDraft);
    }
    const savedTex = readStorage<string>(TEX_SOURCE_KEY, '');
    const savedTexName = readStorage<string>(TEX_NAME_KEY, '');
    if (savedTex) {
      setTexSource(savedTex);
      setTexName(savedTexName || 'resume.tex');
    }
    setHistory(readStorage<MatchSnapshot[]>(MATCH_HISTORY_KEY, []));
  }, [resume, onResumeChange]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    writeStorage(DRAFT_JD_KEY, description);
  }, [description]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    if (!resumeName) writeStorage(DRAFT_RESUME_KEY, resume);
  }, [resume, resumeName]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    writeStorage(TEX_SOURCE_KEY, texSource);
    writeStorage(TEX_NAME_KEY, texName);
  }, [texSource, texName]);

  const effectiveResumeText = texSource ? latexToPlainText(texSource) : resume;
  const canCompare = Boolean(effectiveResumeText.trim() && description.trim());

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
    try {
      const response = await fetch('/api/resume/latex', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          source,
          mode,
          selectedKeywords,
          description,
          fontSize,
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not regenerate your LaTeX CV.');
      }
      const data = await response.json() as Omit<TailoredLatexResponse, 'afterPercent'>;
      const afterMatch = description.trim() ? compareResume(latexToPlainText(data.latex), description) : null;
      setTailored({ ...data, afterPercent: afterMatch?.percent ?? null });
      setLatexView(data.diff.length ? 'diff' : 'source');
    } catch (err) {
      setTailorError(err instanceof Error ? err.message : 'Could not regenerate your LaTeX CV.');
    } finally {
      setTailoring(false);
    }
  }

  function copyLatex(text: string) {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedTex(true);
      setTimeout(() => setCopiedTex(false), 1800);
    }).catch(() => {});
  }

  const allSelectableMissing = match ? [...new Set([...match.missing, ...selectedKeywords])] : selectedKeywords;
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
                if (texSource) {
                  setTexSource(value);
                } else {
                  onResumeChange(value);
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
              placeholder="Paste the role, required skills, and nice-to-have sections (stays in your browser unless you run AI Review or LaTeX Tailor)…"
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
          Offline comparison runs 100% in your browser. Import your Overleaf <code>.tex</code> file to weave missing keywords into the exact same format, font size, and page layout.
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
                      <h4><FileCode2 size={15} /> Tailor CV in LaTeX (keep same format)</h4>
                      <p className="privacy-hint">
                        {texSource
                          ? 'Exact format mode: only the body between \\begin{document} and \\end{document} is edited — your preamble, font size, margins, and macros stay 100% locked.'
                          : 'Clean 1-page ATS template mode. Tip: upload your original .tex file from Overleaf above to keep your exact layout, font size, and spacing.'}
                      </p>
                    </div>
                    {!texSource && (
                      <label className="font-size-select">
                        <span>Text size</span>
                        <select value={fontSize} onChange={(event) => setFontSize(event.target.value as LatexFontSize)}>
                          <option value="10pt">10pt</option>
                          <option value="11pt">11pt</option>
                          <option value="12pt">12pt</option>
                        </select>
                      </label>
                    )}
                  </div>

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

                  <div className="resume-submit-row">
                    <button
                      type="button"
                      className="primary"
                      disabled={tailoring || !selectedKeywords.length}
                      onClick={() => void regenerateLatex()}
                    >
                      <FileCode2 size={16} />
                      {tailoring
                        ? 'Regenerating LaTeX CV…'
                        : `Regenerate LaTeX CV (${selectedKeywords.length} selected)`}
                    </button>
                  </div>

                  {tailorError && <p role="alert" className="error">{tailorError}</p>}

                  {tailored && (
                    <div className="latex-result">
                      <div className="latex-result-top">
                        <div>
                          <div className="answer-heading">
                            <FileCode2 size={15} /> Updated LaTeX CV
                            {tailored.preambleLocked && <span className="mode-pill generated">Preamble locked</span>}
                            {match.percent !== null && tailored.afterPercent !== null && (
                              <span className="mode-pill generated">{match.percent}% → {tailored.afterPercent}% match</span>
                            )}
                          </div>
                        </div>
                        <div className="latex-export-actions">
                          <button type="button" className="sample inline-btn" onClick={() => copyLatex(tailored.latex)}>
                            {copiedTex ? <Check size={14} /> : <Copy size={14} />} {copiedTex ? 'Copied' : 'Copy .tex'}
                          </button>
                          <button type="button" className="sample inline-btn" onClick={() => downloadTex(tailored.latex)}>
                            <Download size={14} /> Download .tex
                          </button>
                          <button type="button" className="primary" onClick={() => openInOverleaf(tailored.latex)}>
                            Open in Overleaf <ExternalLink size={14} />
                          </button>
                        </div>
                      </div>

                      {tailored.warnings.map((warning, idx) => (
                        <p key={idx} className="notice">{warning}</p>
                      ))}

                      {tailored.changesSummary.length > 0 && (
                        <ul className="md-list latex-summary">
                          {tailored.changesSummary.map((item, idx) => <li key={idx}>{item}</li>)}
                        </ul>
                      )}

                      {tailored.diff.length > 0 && (
                        <div className="subtabs">
                          <button
                            type="button"
                            className={latexView === 'diff' ? 'subtab active' : 'subtab'}
                            onClick={() => setLatexView('diff')}
                          >
                            Line changes ({changedLines})
                          </button>
                          <button
                            type="button"
                            className={latexView === 'source' ? 'subtab active' : 'subtab'}
                            onClick={() => setLatexView('source')}
                          >
                            Full .tex
                          </button>
                        </div>
                      )}

                      {latexView === 'diff' && tailored.diff.length > 0 ? (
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
                      ) : (
                        <pre className="code-block latex-code"><code>{tailored.latex}</code></pre>
                      )}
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
