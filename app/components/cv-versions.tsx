'use client';

import { History } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { buildLineDiff } from '@/lib/latex';
import { renderResumeLatex, structuredResumeToPlainText, type ResumeStyle, type StructuredResume } from '@/lib/resume-document';
import type { CvUndoSnapshot } from './ai-assistant';

type CV = { name:string; latex:string; style:ResumeStyle; data?:StructuredResume | null };
type Version = { id:string; created:string; cv:CV };
const url = '/api/resume/versions';

export function useCvVersions({tailored, style, cvFileName}:CvUndoSnapshot, restore:(cv:CV)=>void, busy:boolean) {
  const queue = useRef(Promise.resolve());
  const [status,setStatus] = useState('');
  const [open,setOpen] = useState(false);
  const [rows,setRows] = useState<Version[]>();
  const [error,setError] = useState(false);
  const pending = useRef(0);
  const previous = useRef('');
  function store(cv:CV) {
    const body = JSON.stringify(cv);
    if (previous.current === body) return;
    previous.current = body;
    pending.current++;
    setStatus('Saving…');
    queue.current = queue.current.then(async () => {
      const response = await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body});
      if (!response.ok) throw Error();
      if (--pending.current === 0) setStatus('Saved');
    }).catch(() => {
      previous.current = '';
      pending.current--;
      setStatus('Retry save');
    });
  }

  const data = tailored?.mode === 'template' ? tailored.resumeData : undefined;
  const current = tailored ? {name:cvFileName, style, data,
    latex:data ? renderResumeLatex(data,style) : tailored.latex} : null;
  const body = current?.latex.trim() ? JSON.stringify(current) : '';
  useEffect(() => {
    if (!body) { previous.current = ''; setStatus(''); return; }
    const cv = JSON.parse(body);
    // Coalesce file-name typing without delaying committed content edits.
    if (previous.current && JSON.parse(previous.current).latex === cv.latex) {
      const timer = setTimeout(()=>store(cv),450);
      return ()=>clearTimeout(timer);
    }
    store(cv);
  },[body]);

  async function show() {
    if (current?.latex.trim()) store(current);
    setOpen(true);
    setRows(undefined);
    setError(false);
    try {
      await queue.current;
      const res = await fetch(url,{cache:'no-store'});
      if (!res.ok) throw Error();
      setRows(await res.json());
    } catch { setError(true); }
  }
  const button = <>
    <button className="assistant-icon-pill" type="button" disabled={busy} onClick={show}><History size={16} /> Versions</button>
    {status === 'Retry save' && current
      ? <button type="button" onClick={()=>store(current)}>Retry save</button>
      : current && <small role="status">{status}</small>}
  </>;
  const dialog = open && <VersionDialog rows={rows} error={error} close={()=>setOpen(false)}
    restore={cv=>{restore(cv);setOpen(false);}} />;
  return {button,dialog,store};
}

function describe(cv:CV, source:boolean) {
  const {style:s}=cv;
  return [cv.name, s.fontSize+' · '+s.fontFamily+' · '+s.accentColor+' · '+s.pageSize,
    s.headerAlign+' · '+s.spacing+' · margins '+s.marginX+' / '+s.marginTop+' · links '+s.linkColor,
    '', source || !cv.data ? cv.latex : structuredResumeToPlainText(cv.data)].join('\n');
}

function VersionDialog({rows,error,close,restore}:{
  rows?:Version[];error:boolean;close:()=>void;restore:(cv:CV)=>void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [from,setFrom] = useState(0);
  const [against,setAgainst] = useState(1);
  const [source,setSource] = useState(false);
  useEffect(()=>{
    const el=ref.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  const first=rows?.[from], second=rows?.[against];
  const code = source || !first?.cv.data || (!!second && !second.cv.data);
  const left=first ? describe(first.cv,code) : '';
  const right=second ? describe(second.cv,code) : '';
  const diff=second && Math.max(left.split('\n').length,right.split('\n').length)<=400
    ? buildLineDiff(left,right) : null;
  function column(primary:boolean) {
    const text=primary?left:right;
    const lines=diff?.filter(l=>l.type!==(primary?'added':'removed'));
    const label=primary?'Version to restore':'Compare with';
    return <div>
      <label>{label}
        <select value={primary?from:against} onChange={e=>(primary?setFrom:setAgainst)(Number(e.target.value))}>
          {rows?.map(({id,created,cv},i)=><option key={id} value={i}>
            {i===0?'Latest':'#'+(rows.length-i)} · {new Date(created).toLocaleString()} · {cv.name}
          </option>)}
        </select>
      </label>
      <pre>{lines ? lines.map((line,i)=><span key={i} className={line.type}>{line.type==='same'?'  ':primary?'− ':'+ '}{line.text}{'\n'}</span>) : text}</pre>
    </div>;
  }
  return <dialog ref={ref} className="card review-dialog version-dialog" aria-labelledby="versions-title" onCancel={close}>
    <header>
      <div className="review-heading"><h2 id="versions-title">CV versions</h2>
        <button type="button" className="link-button" onClick={close}>Close</button></div>
      <p>Last 20 saved versions across your CVs. Restoring creates a new copy in the editor.</p>
      {first?.cv.data && (!second || second.cv.data) && <label><input type="checkbox" checked={source} onChange={e=>setSource(e.target.checked)} /> Show LaTeX</label>}
    </header>
    <div className="version-scroll">
      {first && !first.cv.data && <p>This version restores the exact LaTeX source.</p>}
      {first ? <div className="review-pair">{column(true)}{rows!.length>1 && column(false)}</div> :
        error?'Unable to load versions. Close and try again.':rows?'Create or recompile a CV to save your first version.':'Loading versions…'}
    </div>
    {first && <footer><button className="primary" type="button" onClick={()=>restore(first.cv)}>Restore selected version</button></footer>}
  </dialog>;
}
