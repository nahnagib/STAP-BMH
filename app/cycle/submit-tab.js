'use client';
// UX slice 5 (D-90): Submit — the one place where a Director, Senior Manager or Manager submits their plan.
// The checklist is the server's pre-flight answer (GET scopes/:node/preflight = the shared submit check,
// validateScopeForSubmission, D-83); this page only groups and words it (lib/ux/flow.mjs) and links each problem to
// where it is fixed (the row on Split Target, the person on My Team, or Reviews). Submit goes through the workflow
// engine with the scope / plan / reference versions this page was built on; the server refuses it anyway if not ready.
import {Fragment,useEffect,useState} from 'react';
import {CheckCircle2,XCircle,Clock,CornerUpLeft} from 'lucide-react';
import {useT} from '../i18n.js';
import {Notice,useAction,ConfirmButton} from './common.js';
import {Timeline} from './approval-bits.js';
import {lydPlain,lydShort} from '../../lib/format.mjs';
import {preflightItems,submitReadiness,submitState,teamMark} from '../../lib/ux/flow.mjs';

const APPROVED=['APPROVED','LOCKED'];
function Mark({ok}){
 const {t}=useT(),Icon=ok===true?CheckCircle2:ok===false?XCircle:Clock;
 return <Icon size={20} className="sb-mark" role="img" aria-label={t(ok===true?'submit.state.ok':ok===false?'submit.state.bad':'submit.state.pending')}/>;
}

export default function SubmitTab({api,data,session,onFix,onChange,embedded=false}){   // embedded: the Request approval box under Reviews (D-138)
 const {t,date,company,role,locale}=useT(),act=useAction(),c=data.cycle;
 const [mine,setMine]=useState(null),[node,setNode]=useState(null),[pf,setPf]=useState(null),[done,setDone]=useState(null);
 const [pickSeg,setPickSeg]=useState(null);   // D-113: the segments ticked (null = every segment still being split)
 useEffect(()=>setPickSeg(null),[node]);
 const load=async(n=node)=>{if(!n)return;setPf(await api(`cycles/${c.id}/scopes/${n}/preflight`));};
 useEffect(()=>{act.run(async()=>{const s=(await api(`cycles/${c.id}/scopes`)).filter(x=>x.allocates);setMine(s);
  const first=(s.find(x=>!['SUBMITTED','UNDER_REVIEW',...APPROVED].includes(x.status))||s[0])?.id||null;setNode(first);if(first)await load(first);});},[c.id,c.version,session.role]);
 if(!mine||(node&&!pf))return act.error?<Notice error={act.error}/>:<p className="sub">{t('common.loading')}</p>;
 if(!node)return <p>{t('submit.none')}</p>;
 const cur=pf.cycle.currency||'LYD',items=preflightItems(pf),{state,returned}=submitState(pf);
 // D-113: a channel plan with several segments goes up segment by segment — only the ticked ones count
 const segs=pf.segments?.length>1?pf.segments:null,open=segs?segs.filter(x=>x.status==='BEING_SPLIT'):[];
 const chosen=segs?(pickSeg??open.map(x=>x.cell)).filter(id=>open.some(x=>x.cell===id)):null;
 const hard=pf.blockers.some(b=>['STAGE','ALREADY_SUBMITTED','NOT_OWNER','ACT_AS_FIRST'].includes(b.code));
 const segBad=segs?open.filter(x=>chosen.includes(x.cell)).reduce((n,x)=>n+x.problems.length,0):0;
 const ready=segs?{ok:!hard&&chosen.length>0&&!segBad,reason:chosen.length?'seg.submit.bad':'seg.submit.none',n:segBad}:submitReadiness(pf,items);
 const cellName=p=>p.company?`${company(p.company)} ${p.channel}`:'';
 const who=x=>x.holder?`${x.name} (${x.holder})`:x.name;
 const team=pf.team||[],teamById=new Map(team.map(x=>[x.node,x]));
 // a problem in plain words; amounts short (1.2M) with the exact figure on hover
 const amountLine=p=><span title={t('submit.exact',{amount:lydPlain(p.amount),cur:p.unit||cur})}>{t('submit.p.'+p.kind,{cell:cellName(p),amount:lydShort(p.amount),cur:p.unit||cur})}</span>;
 const textOf=p=>{
  if((p.code==='NOT_RECONCILED'||p.code==='EMPLOYEE_TOTAL_MISMATCH')&&p.kind&&p.amount!==null&&p.amount!==undefined)return amountLine(p);
  if(p.code==='CHILD_NOT_APPROVED'){const k=teamById.get(p.node)||{name:p.name},s=p.status;
   return <span>{t(s==='SUBMITTED'||s==='UNDER_REVIEW'?'submit.p.child.SUBMITTED':s==='RETURNED_FOR_REVISION'?'submit.p.child.RETURNED_FOR_REVISION':'submit.p.child.open',{name:who(k)})}</span>;}
  return <span>{p.messages?.[locale]||p.message}</span>;};
 // the levels below that hold the submit up: one line per situation, each name a link to where it moves on
 const childGroups=ps=>{const g=new Map();for(const p of ps){const k=p.status==='SUBMITTED'||p.status==='UNDER_REVIEW'?'SUBMITTED':p.status==='RETURNED_FOR_REVISION'?'RETURNED_FOR_REVISION':'open';
   if(!g.has(k))g.set(k,[]);g.get(k).push(p);}return [...g.entries()];};
 const fixLabel=p=>p.fix?.page==='reviews'?t('submit.fix.review'):p.code==='CHILD_NOT_APPROVED'?t('submit.fix.open'):t('submit.fix');
 const submit=()=>act.run(async()=>{
  try{const r=await api(`cycles/${c.id}/scopes/${node}/submit`,{method:'POST',data:{version:pf.scope.version,planVersion:pf.cycle.planVersion,referenceVersion:pf.cycle.referenceVersion,...(segs?{cells:chosen}:{})}});
   if(r.status==='PARTLY_SUBMITTED'){setPickSeg(null);act.setMessage(t('seg.submit.partly',{cells:r.segments.map(id=>{const x=segs.find(y=>y.cell===id);return x?`${company(x.company)} ${x.channel}`:id;}).join(', ')}));}else setDone(r);
   onChange?.({flash:t('rb.requested',{what:pf.node.name})});return;}   // REVIEWS_CCO Part 5: the message at the top
  finally{await load();}
  onChange?.();});
 const reviewer=done?.reviewer||pf.reviewer;
 const nextLines=()=>{const r=reviewer;
  if(r?.auto||done?.status==='APPROVED')return [t('submit.next.auto')];
  const first=r?.role==='Admin'?t(r.name?'submit.next.admin':'submit.next.adminNoName',{name:r.name||''})
   :r?.name?t('submit.next.reviewer',{name:r.name,role:role(r.role)}):t('submit.next.reviewerNoName',{role:role(r?.role)||''});
  return [first,t('submit.next.locked'),t('submit.next.back')];};

 return <section className="submit-page">
  <div className="sb-head"><div>{embedded?null:<h2>{t('submit.title')}</h2>}<p className="sub">{t('submit.intro',{name:pf.node.name})}</p></div>
   {mine.length>1?<label className="plan-pick">{t('submit.pick')} <select value={node} onChange={e=>{const n=e.target.value;setNode(n);setPf(null);setDone(null);act.run(()=>load(n));}}>
    {mine.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>:null}</div>
  <Notice error={act.error} message={act.message}/>
  {segs&&state!=='submitted'&&state!=='approved'?<section className="seg-submit" aria-labelledby="seg-submit-h"><h3 id="seg-submit-h">{t('seg.submit.title')}</h3><p className="sub">{t('seg.submit.hint')}</p>
   <ul>{segs.map(x=>{const on=chosen.includes(x.cell),isOpen=x.status==='BEING_SPLIT';
    return <li key={x.cell} className={isOpen?(x.problems.length?'bad':'ok'):'up'}><label><input type="checkbox" disabled={!isOpen||state==='readonly'} checked={isOpen&&on} onChange={e=>setPickSeg((pickSeg??open.map(y=>y.cell)).filter(id=>id!==x.cell).concat(e.target.checked?[x.cell]:[]))}/> <strong>{company(x.company)} {x.channel}</strong></label>
     {isOpen&&x.team?.total?<small className="sub">{' · '}{x.team.waiting.length?t('seg.req.waiting',{names:x.team.waiting.join(locale==='ar'?'، ':', ')}):t('seg.req.approved',{done:x.team.approved,n:x.team.total})}</small>:null}
     {isOpen?<small className={x.problems.length?'rv-count red':'rv-count green'}>{' · '}{x.problems.length?t('seg.submit.bad',{n:x.problems.length}):t('seg.req.ready')}</small>:<small className="sub"> · {t('seg.submit.up',{stage:t('seg.stage.'+x.status)})}</small>}
     {isOpen&&x.problems.length?<ul className="sb-probs">{x.problems.map((p,i)=><li key={i}><bdi>{textOf(p)}</bdi>{p.fix?<button type="button" className="link small" onClick={()=>onFix?.(p.fix)}>{fixLabel(p)}</button>:null}</li>)}</ul>:null}</li>;})}</ul></section>:null}

  {returned&&pf.sentBack?<div className="notice error sb-returned" role="status"><CornerUpLeft size={18} aria-hidden="true"/> <div>
   <strong>{pf.sentBack.by?t('submit.returned',{by:pf.sentBack.by}):t('submit.returned.anon')}</strong> <q><bdi>{pf.sentBack.comment}</bdi></q>
   <p className="sub">{t('submit.returned.fix')}</p></div></div>:null}

  {state==='submitted'||state==='approved'?<div className={'sb-done '+state} role="status">
   <h3><CheckCircle2 size={22} aria-hidden="true"/> {t(state==='approved'?'submit.approved.title':'submit.done.title')}</h3>
   {pf.scope.submittedAt?<p>{t('submit.done.when',{date:date(pf.scope.submittedAt)})}</p>:null}
   <h4>{t('submit.next.title')}</h4>
   <ul>{(state==='approved'?[t('submit.approved.next')]:nextLines()).map((x,i)=><li key={i}>{x}</li>)}</ul>
  </div>:<>
   {/* D-113: with several segments their own list above is the checklist (only the ticked ones count) */}
   <ol className="sb-list" hidden={!!segs}>{items.map(it=>{const done=team.filter(x=>APPROVED.includes(x.status)).length;
    // REVIEWS_CCO Part 4.4: green only when the count is complete (n of n), never "0 of 1" with a green tick
    const ok=it.key==='team'?teamMark(it.ok,done,team.length):it.ok;
    return <li key={it.key} className={ok===true?'ok':ok===false?'bad':'pending'}>
    <div className="sb-item"><Mark ok={ok}/><strong>{t('submit.item.'+it.key)}</strong>
     {it.key==='team'?<small className="sub"> · {t('submit.team.count',{done,n:team.length})}</small>:null}</div>
    {it.ok===null?<p className="sub sb-note">{t('submit.people.pending')}</p>:null}
    {it.key==='team'&&it.problems.length?<ul className="sb-probs">{childGroups(it.problems).map(([k,ps])=><li key={k}>
     <span>{t('submit.g.'+k,{n:ps.length})}</span> <span className="sb-names">{ps.map((p,i)=><Fragment key={p.node}>{i?<span aria-hidden="true"> · </span>:null}
      {p.fix?<button type="button" className="link small" title={fixLabel(p)} onClick={()=>onFix?.(p.fix)}><bdi>{who(teamById.get(p.node)||{name:p.name})}</bdi></button>:<bdi>{p.name}</bdi>}</Fragment>)}</span></li>)}</ul>
    :it.problems.length?<ul className="sb-probs">{it.problems.map((p,i)=><li key={i}><bdi>{textOf(p)}</bdi>
     {p.fix?<button type="button" className="link small" onClick={()=>onFix?.(p.fix)}>{fixLabel(p)}</button>:null}</li>)}</ul>:null}
   </li>;})}</ol>
   <div className="sb-actions">
    {ready.ok?<span className="sb-ready"><CheckCircle2 size={18} aria-hidden="true"/> {t('submit.ready')}</span>
     :<span className="sb-why" id="sb-why">{t(ready.reason,{n:ready.n})}</span>}
    {state!=='readonly'?<span aria-describedby={ready.ok?undefined:'sb-why'}><ConfirmButton label={t('submit.button')} confirm={t('submit.confirm',{name:pf.node.name})} disabled={!ready.ok||act.busy} onConfirm={submit}/></span>:null}
   </div>
  </>}
  <Timeline items={pf.timeline}/>
 </section>;
}
