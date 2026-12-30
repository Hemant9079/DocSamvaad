'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { RequestReview, ReviewChange } from '@/lib/resume-review';

type Pending = {
  changes: ReviewChange[];
  note?: string;
  onApply?: (selection: number[]) => Promise<void>;
  resolve: (selection: number[]) => void;
};

export function useChangeReview() {
  const [pending, setPending] = useState<Pending | null>(null);
  const busy = useRef(false);
  const requestReview: RequestReview = (changes, note, onApply) => {
    if (!changes.length || busy.current) return Promise.resolve([]);
    busy.current = true;
    return new Promise(resolve => setPending({ changes, note, onApply, resolve }));
  };
  const dialog = pending && <ReviewDialog changes={pending.changes} note={pending.note} onApply={pending.onApply} finish={selection => {
    busy.current = false;
    setPending(null);
    pending.resolve(selection);
  }} />;
  return {requestReview, dialog};
}

function ReviewDialog({changes, note, onApply, finish}: Omit<Pending,'resolve'> & {finish:(selection:number[])=>void}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [accepted, setAccepted] = useState(() => changes.map(() => true));
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const selected = accepted.flatMap((yes,i) => yes ? [i] : []);
  async function apply() {
    if (applying || !selected.length) return;
    setApplying(true);
    setError('');
    try {
      await onApply?.(selected);
      finish(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply changes. Try again.');
      setApplying(false);
    }
  }
  return (
    <dialog ref={ref} className="card review-dialog" aria-labelledby="review-title"
      onCancel={event => {event.preventDefault(); if (!applying) finish([]);}}>
      <header inert={applying}>
        <div className="review-heading">
          <h2 id="review-title">Review changes</h2>
          <button type="button" className="icon-button" aria-label="Cancel review" onClick={() => finish([])}><X size={19}/></button>
        </div>
        <div className="review-options">
          <span aria-live="polite">{selected.length} of {changes.length} selected</span>
          <button type="button" className="link-button" onClick={() => setAccepted(changes.map(() => true))}>Accept all</button>
          <button type="button" className="link-button" onClick={() => setAccepted(changes.map(() => false))}>Reject all</button>
        </div>
      </header>
      <div className="review-scroll" inert={applying}>
        {note && <p className="review-note">{note}</p>}
        {changes.map((item,i) => (
          <section className="review-item" key={i} data-accepted={accepted[i]}>
            <div className="review-heading">
              <h3 id={'change-' + i}>{item.label}</h3>
              <div role="group" aria-labelledby={'change-' + i}>
                {[true,false].map(yes => (
                  <button key={String(yes)} type="button" aria-pressed={yes === accepted[i]}
                    onClick={() => setAccepted(prev => prev.map((value,j) => i === j ? yes : value))}>
                    {yes ? <Check size={14}/> : <X size={14}/>}{yes ? 'Accept' : 'Reject'}
                  </button>
                ))}
              </div>
            </div>
            <div className="review-pair">
              <div><b>Before</b><p>{item.before || '—'}</p></div>
              <div><b>After</b><p>{item.after || '—'}</p></div>
            </div>
          </section>
        ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <footer>
        <button type="button" className="sample" disabled={applying} onClick={() => finish([])}>Discard</button>
        <button type="button" className="primary" disabled={applying || !selected.length} onClick={apply}>
          {applying ? 'Applying…' : `Apply ${selected.length} ${selected.length === 1 ? 'change' : 'changes'}`}
        </button>
      </footer>
    </dialog>
  );
}
