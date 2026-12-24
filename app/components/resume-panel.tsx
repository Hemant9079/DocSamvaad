'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowDownToLine, ArrowRight, BriefcaseBusiness, Clock, Sparkles, Trash2,
} from 'lucide-react';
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

const DRAFT_RESUME_KEY = 'docsamvaad:resume-draft';
const DRAFT_JD_KEY = 'docsamvaad:jd-draft';
const MATCH_HISTORY_KEY = 'docsamvaad:match-history';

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
  const [description, setDescription] = useState('');
  const [match, setMatch] = useState<ResumeComparison | null>(null);
  const [history, setHistory] = useState<MatchSnapshot[]>([]);
  const [review, setReview] = useState<ResumeReview | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState('');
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

  function submitMatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resume.trim() || !description.trim()) return;
    const result = compareResume(resume, description);
    setMatch(result);
    setReview(null);
    setReviewError('');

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
    if (reviewing || !resume.trim() || !description.trim()) return;
    setReviewing(true);
    setReviewError('');
    try {
      const response = await fetch('/api/resume/review', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resume, description }),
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

  return (
    <form className="card resume-card" onSubmit={submitMatch}>
      <div className="card-header">
        <div className="section-title">
          <BriefcaseBusiness size={17} />
          <h2>Compare resume and job</h2>
        </div>
        <span className="count">Weighted match</span>
      </div>
      <div className="resume-body">
        <div className="resume-fields">
          <div className="field">
            <label htmlFor="resume">Your resume</label>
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
              className="sample"
              disabled={loading}
              onClick={() => resumeInput.current?.click()}
            >
              <ArrowDownToLine size={16} />
              {loading ? 'Reading PDF…' : resumeName || 'Import resume PDF'}
            </button>
            {resumeName && (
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
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            )}
            <textarea
              id="resume"
              placeholder="Or paste your resume here (saved locally in this browser)…"
              maxLength={50_000}
              value={resume}
              onChange={(event) => {
                onResumeChange(event.target.value);
                setMatch(null);
                setReview(null);
              }}
            />
            {notice && <p className="notice" role="status">{notice}</p>}
            {error && <p role="alert" className="error">{error}</p>}
          </div>

          <div className="field">
            <label htmlFor="job">Job description</label>
            <textarea
              id="job"
              placeholder="Paste the role, required skills, and nice-to-have sections (stays in your browser unless you run AI Review)…"
              maxLength={25_000}
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                setMatch(null);
                setReview(null);
              }}
            />
          </div>
        </div>

        <div className="resume-submit-row">
          <button type="submit" className="primary" disabled={!resume.trim() || !description.trim() || loading}>
            Compare offline <ArrowRight size={17} />
          </button>
          <button
            type="button"
            className="sample inline-btn"
            disabled={!resume.trim() || !description.trim() || loading || reviewing}
            onClick={() => void runAiReview()}
          >
            <Sparkles size={16} /> {reviewing ? 'Reviewing with Gemini…' : 'AI review (uses Gemini)'}
          </button>
        </div>
        <p className="privacy-hint">
          Offline comparison runs 100% in your browser with alias &amp; multi-word skill matching. AI review sends the pasted text to Gemini only when you click it.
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
