'use client';

import { useEffect, useState } from 'react';
import {
  ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, Layers, ListChecks, RotateCcw, Trash2, XCircle,
} from 'lucide-react';
import type { ChatSection, Citation, Flashcard, QuizQuestion, SavedDocument, StudyDeck, StudyDeckKind } from '@/lib/study';

type ProgressMap = Record<string, { box: number; dueAt: number }>;

const PROGRESS_KEY = 'docsamvaad:srs-progress';

function loadProgress(): ProgressMap {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? '{}') as ProgressMap;
  } catch {
    return {};
  }
}

function saveProgress(progress: ProgressMap) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

export function StudyPanel({
  workspace,
  documents,
  selectedDocIds,
  decks,
  onDeckCreated,
  onDeckDeleted,
  onPreviewCitation,
}: {
  workspace: ChatSection;
  documents: SavedDocument[];
  selectedDocIds: string[];
  decks: StudyDeck[];
  onDeckCreated: (deck: StudyDeck) => void;
  onDeckDeleted: (id: string) => void;
  onPreviewCitation: (citation: Citation) => void;
}) {
  const [activeDeckId, setActiveDeckId] = useState<string | null>(decks[0]?.id ?? null);
  const [creating, setCreating] = useState<StudyDeckKind | null>(null);
  const [error, setError] = useState('');
  const [showSets, setShowSets] = useState(false);
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [progress, setProgress] = useState<ProgressMap>({});
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});

  useEffect(() => {
    setProgress(loadProgress());
  }, []);

  useEffect(() => {
    if (!decks.length) {
      setActiveDeckId(null);
      return;
    }
    if (!activeDeckId || !decks.some((deck) => deck.id === activeDeckId)) {
      setActiveDeckId(decks[0].id);
      setCardIndex(0);
      setFlipped(false);
      setQuizAnswers({});
    }
  }, [decks, activeDeckId]);

  const activeDeck = decks.find((deck) => deck.id === activeDeckId) ?? null;

  async function generate(kind: StudyDeckKind) {
    if (creating || !documents.length) return;
    setError('');
    setCreating(kind);
    try {
      const response = await fetch('/api/study', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          workspace,
          kind,
          count: kind === 'flashcards' ? 8 : 5,
          documentIds: selectedDocIds.length ? selectedDocIds : undefined,
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not generate study set.');
      }
      const deck = await response.json() as StudyDeck;
      onDeckCreated(deck);
      setShowSets(false);
      setActiveDeckId(deck.id);
      setCardIndex(0);
      setFlipped(false);
      setQuizAnswers({});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate study set.');
    } finally {
      setCreating(null);
    }
  }

  async function removeDeck(id: string) {
    setError('');
    try {
      const response = await fetch(`/api/study/${id}`, { method: 'DELETE' });
      if (!response.ok && response.status !== 204) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? 'Could not delete study set.');
      }
      onDeckDeleted(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete study set.');
    }
  }

  function rateCard(deckId: string, index: number, rating: 'again' | 'good' | 'easy') {
    const key = `${deckId}:${index}`;
    const current = progress[key]?.box ?? 0;
    const nextBox = rating === 'again' ? 0 : rating === 'good' ? Math.min(4, current + 1) : Math.min(4, current + 2);
    const days = [0, 1, 3, 7, 14][nextBox];
    const next: ProgressMap = {
      ...progress,
      [key]: { box: nextBox, dueAt: Date.now() + days * 86_400_000 },
    };
    setProgress(next);
    saveProgress(next);
    setFlipped(false);
    if (activeDeck && index < activeDeck.items.length - 1) setCardIndex(index + 1);
  }

  function citationButton(citation: Citation) {
    const doc = documents.find(({ id }) => id === citation.documentId);
    if (!doc) return <span className="muted-tag">{citation.document} · p.{citation.page} (removed)</span>;
    if (!doc.hasPdf) return <span className="muted-tag">{citation.document} · p.{citation.page}</span>;
    return (
      <button type="button" className="link-button" onClick={() => onPreviewCitation(citation)}>
        {citation.document} · Page {citation.page} <ArrowRight size={13} />
      </button>
    );
  }

  const scopeLabel = selectedDocIds.length
    ? `${selectedDocIds.length} selected ${selectedDocIds.length === 1 ? 'PDF' : 'PDFs'}`
    : `all ${documents.length} ${documents.length === 1 ? 'source' : 'sources'}`;

  return (
    <div className="study-panel">
      <div className="study-actions">
        <p className="study-scope">
          {documents.length
            ? `Create a study set from ${scopeLabel}.`
            : 'Add a PDF first to create flashcards or practice quizzes.'}
        </p>
        <div className="study-action-buttons">
          <button
            type="button"
            className="primary"
            disabled={!documents.length || !!creating}
            onClick={() => void generate('flashcards')}
          >
            <Layers size={16} /> {creating === 'flashcards' ? 'Creating…' : 'New flashcards'}
          </button>
          <button
            type="button"
            className="sample inline-btn"
            disabled={!documents.length || !!creating}
            onClick={() => void generate('quiz')}
          >
            <ListChecks size={16} /> {creating === 'quiz' ? 'Creating…' : 'New quiz'}
          </button>
        </div>
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      {!decks.length ? (
        <div className="welcome study-empty">
          <div className="study-card-stack" aria-hidden="true"><span /><span /><span /></div>
          <h3>{documents.length ? 'Create your first study set' : 'Start with a PDF'}</h3>
          <p>{documents.length ? 'Choose flashcards to practise recall or a quiz to test your understanding.' : 'Add a PDF in Sources to make flashcards and quizzes.'}</p>
        </div>
      ) : (
        <>
        <button type="button" className="sample sets-toggle" onClick={() => setShowSets(!showSets)}>{showSets ? "Back to study" : "Saved sets (" + decks.length + ")"}</button>
        <div className={showSets ? "study-layout showing-sets" : "study-layout"}>
          <div className="deck-list" role="tablist" aria-label="Saved study sets">
            <div className="deck-list-title">Saved sets ({decks.length})</div>
            {decks.map((deck) => (
              <div key={deck.id} className={deck.id === activeDeckId ? 'deck-item active' : 'deck-item'}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={deck.id === activeDeckId}
                  onClick={() => {
                    setShowSets(false);
                    setActiveDeckId(deck.id);
                    setCardIndex(0);
                    setFlipped(false);
                    setQuizAnswers({});
                  }}
                >
                  {deck.kind === 'flashcards' ? <Layers size={15} /> : <ListChecks size={15} />}
                  <span>
                    <strong>{deck.title}</strong>
                    <small>{new Date(deck.createdAt).toLocaleDateString()} · {deck.items.length} {deck.kind === 'flashcards' ? 'card' : 'question'}{deck.items.length === 1 ? '' : 's'}</small>
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Delete ${deck.title}`}
                  onClick={() => void removeDeck(deck.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          {activeDeck && activeDeck.kind === 'flashcards' && (() => {
            const cards = activeDeck.items as Flashcard[];
            const card = cards[Math.min(cardIndex, cards.length - 1)];
            const status = progress[`${activeDeck.id}:${cardIndex}`];
            const mastered = cards.filter((_, idx) => (progress[`${activeDeck.id}:${idx}`]?.box ?? 0) >= 2).length;
            return (
              <div className="flashcard-view">
                <div className="study-meta">
                  <span>Card {cardIndex + 1} of {cards.length}</span>
                  <span className="count">{mastered}/{cards.length} mastered</span>
                </div>
                <progress className="study-progress" aria-label="Cards mastered" value={mastered} max={cards.length} />
                <button
                  type="button"
                  className={flipped ? 'flashcard flipped' : 'flashcard'}
                  onClick={() => setFlipped(!flipped)}
                  aria-label={flipped ? 'Show question' : 'Reveal answer'}
                >
                  <span className="flashcard-label">{flipped ? 'Answer' : 'Question'} <span>{cardIndex + 1} / {cards.length}</span></span>
                  <span className="flashcard-text" key={flipped ? 'answer' : 'question'}>{flipped ? card.back : card.front}</span>
                  <small>{flipped ? 'Tap to flip back' : 'Tap to reveal answer'}</small>
                </button>
                <div className="flashcard-footer">
                  <div className="flashcard-nav">
                    <button
                      type="button"
                      className="icon-button"
                      disabled={cardIndex === 0}
                      aria-label="Previous card"
                      onClick={() => { setCardIndex(cardIndex - 1); setFlipped(false); }}
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      disabled={cardIndex >= cards.length - 1}
                      aria-label="Next card"
                      onClick={() => { setCardIndex(cardIndex + 1); setFlipped(false); }}
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>
                  <div className="srs-buttons">
                    <button type="button" className="srs-btn again" onClick={() => rateCard(activeDeck.id, cardIndex, 'again')}>Again</button>
                    <button type="button" className="srs-btn good" onClick={() => rateCard(activeDeck.id, cardIndex, 'good')}>Good</button>
                    <button type="button" className="srs-btn easy" onClick={() => rateCard(activeDeck.id, cardIndex, 'easy')}>Easy</button>
                  </div>
                </div>
                <div className="study-citation">
                  {citationButton(card.citation)}
                  {status && status.box > 0 && (
                    <small>Next review in {[0, 1, 3, 7, 14][status.box]} day{status.box === 1 ? '' : 's'}</small>
                  )}
                </div>
              </div>
            );
          })()}

          {activeDeck && activeDeck.kind === 'quiz' && (() => {
            const questions = activeDeck.items as QuizQuestion[];
            const answeredCount = Object.keys(quizAnswers).length;
            const score = questions.reduce(
              (total, q, idx) => total + (quizAnswers[idx] === q.correctIndex ? 1 : 0),
              0,
            );
            return (
              <div className="quiz-view">
                <div className="study-meta">
                  <span>{answeredCount}/{questions.length} answered</span>
                  {answeredCount > 0 && (
                    <button type="button" className="link-button" onClick={() => { setCardIndex(0); setQuizAnswers({}); }}>
                      <RotateCcw size={13} /> Retake quiz
                    </button>
                  )}
                </div>
                <progress className="study-progress" aria-label="Questions answered" value={answeredCount} max={questions.length} />
                {answeredCount === questions.length && (
                  <div className="quiz-score">
                    <strong>Score: {score} / {questions.length}</strong> ({Math.round((score / questions.length) * 100)}%)
                  </div>
                )}
                {questions.map((item, qIdx) => {
                  if (qIdx !== cardIndex) return null;
                  const chosen = quizAnswers[qIdx];
                  const isAnswered = chosen !== undefined;
                  return (
                    <div key={qIdx} className="quiz-question">
                      <p className="quiz-prompt">{qIdx + 1}. {item.question}</p>
                      <div className="quiz-options">
                        {item.options.map((option, oIdx) => {
                          let state = '';
                          if (isAnswered) {
                            if (oIdx === item.correctIndex) state = 'correct';
                            else if (oIdx === chosen) state = 'wrong';
                          }
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              className={`quiz-option ${state}`}
                              disabled={isAnswered}
                              onClick={() => setQuizAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                            >
                              {isAnswered && oIdx === item.correctIndex && <CheckCircle2 size={15} />}
                              {isAnswered && oIdx === chosen && oIdx !== item.correctIndex && <XCircle size={15} />}
                              <span>{option}</span>
                            </button>
                          );
                        })}
                      </div>
                      {isAnswered && (
                        <div className="quiz-feedback">
                          <p>{item.explanation}</p>
                          <div className="study-citation">{citationButton(item.citation)}</div>
                        </div>
                      )}
                    </div>
                  );
                })}
                <div className="quiz-navigation">
                  <button className="sample" disabled={cardIndex === 0} onClick={() => setCardIndex(cardIndex - 1)}>Previous</button>
                  <span>{cardIndex + 1} / {questions.length}</span>
                  <button className="primary" disabled={cardIndex >= questions.length - 1} onClick={() => setCardIndex(cardIndex + 1)}>Next</button>
                </div>
              </div>
            );
          })()}
        </div>
        </>
      )}
    </div>
  );
}
