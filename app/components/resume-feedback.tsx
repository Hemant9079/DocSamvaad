'use client';

import { useState } from 'react';
import { ratings, reasons, type Rating, type Kind } from '@/lib/resume-feedback';

export function ResumeFeedback({kind,context,id}:{kind:Kind;context:string;id:string}) {
  const [rating,setRating] = useState<Rating>();
  const [reason,setReason] = useState('');
  const [status,setStatus] = useState<'idle'|'sending'|'saved'|'error'>('idle');
  const busy = status === 'sending';
  const question = kind === 'edit' ? 'Were these edits accurate?' : 'Was this match accurate?';
  async function submit() {
    if (!rating || busy || (rating !== 'accurate' && !reason)) return;
    setStatus('sending');
    try {
      const response = await fetch('/api/resume/feedback',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id,kind,context,rating,reason}),
      });
      if (!response.ok) throw Error();
      setStatus('saved');
    } catch { setStatus('error'); }
  }
  return <div className="cv-feedback" role="group" aria-label={question}>
    {status === 'saved' && rating ? <>
      <span role="status">Feedback saved · {ratings[rating]}</span>
      <button type="button" onClick={()=>setStatus('idle')}>Change</button>
    </> : <>
      <strong>{question}</strong>
      {(Object.keys(ratings) as Rating[]).map(key=>
        <button type="button" key={key} aria-pressed={key===rating} disabled={busy}
          onClick={()=>{setRating(key);setReason('');setStatus('idle');}}>{ratings[key]}</button>)}
      {rating && <>
        {rating !== 'accurate' && <select aria-label="What went wrong?" value={reason} disabled={busy}
          onChange={event=>setReason(event.target.value)}>
          <option value="">What went wrong?</option>
          {Object.entries(reasons[kind]).map(([key,label])=><option value={key} key={key}>{label}</option>)}
        </select>}
        <small>Optional feedback is linked to your account. We save your choices and result category without the document text.</small>
        <button type="button" className="feedback-send" disabled={busy || (rating!=='accurate' && !reason)}
          onClick={submit}>{busy?'Sending…':'Send feedback'}</button>
        {status==='error' && <span role="alert">Could not save feedback. Please try again.</span>}
      </>}
    </>}
  </div>;
}
