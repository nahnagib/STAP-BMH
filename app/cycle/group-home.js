'use client';
// REVIEWS_CCO Part 8.2 / Part 6: the group target, top-down — three rows of three boxes (BMH Group | B2B | B2C,
// Majaal | Majaal B2B | Majaal B2C, Tika | Tika B2B | Tika B2C). The first box of each row is the total, in the total
// colour (--stap-total, blue); the two after it are its parts, in the part colour (--stap-part). Each box: the target
// value (LYD) big, the target volume per unit under it (never added across different units, rule 5), vs last year,
// vs forecast, and where it stands in plain words. A part box opens that segment; a total box the segments under it.
// Everything comes from GET /cycles/:id/group; nothing is computed here.
import {useEffect,useState} from 'react';
import {ArrowRight} from 'lucide-react';
import {useT} from '../i18n.js';
import {Notice,useAction} from './common.js';
import {lydPlain,lydShort} from '../../lib/format.mjs';

export function Box({box,cur,total=false,onOpen,role}){
 const {t,company,num}=useT();
 const label=box.label.group?t('gh.group'):box.label.channel&&box.label.company?`${company(box.label.company)} ${box.label.channel}`:box.label.company?company(box.label.company):box.label.channel;
 const pct=(v,k)=>v===null||v===undefined?<span>{t(k)} —</span>:<span>{t(k)} <strong>{Number(v)>0?'+':''}{num(v,1)}%</strong></span>;
 const st=box.status,stText=!st?null:st.key==='MIXED'?Object.entries(st.parts).map(([k,n])=>t('gh.st.n.'+k,{n})).join(' · ')
  :t('gh.st.'+(st.key==='PENDING_CCO'&&role==='CCO'?'READY':st.key),{n:st.n??0});
 return <button type="button" className={'gh-box '+(total?'gh-total':'gh-part')+(st?' gh-st-'+(st.key==='PENDING_CCO'&&role==='CCO'?'ready':String(st.key).toLowerCase()):'')} onClick={()=>onOpen?.(box)} data-box={total?'total':'part'}>
  <span className="gh-label">{label}</span>
  <span className="gh-value" title={box.value===null?undefined:`${lydPlain(box.value)} ${cur}`}>{box.value===null?t('common.na'):lydShort(box.value)} <small>{cur}</small></span>
  <span className="gh-vol">{box.volumes.length?box.volumes.map(v=><span key={v.unit} title={`${lydPlain(v.volume)} ${v.unit}`}>{lydShort(v.volume)} {v.unit}</span>):<span>—</span>}</span>
  <span className="gh-pcts">{pct(box.vsLastYear,'gh.vsLy')}{pct(box.vsForecast,'gh.vsFc')}</span>
  {stText?<span className="gh-status">{stText}</span>:null}
 </button>;
}

export default function GroupHome({api,data,session,onOpenSegment,onOpenSegments,onApprovals,onFinal}){
 const {t}=useT(),act=useAction(),c=data.cycle;
 const [g,setG]=useState(null);
 useEffect(()=>{act.run(async()=>setG(await api(`cycles/${c.id}/group`)));},[c.id,c.version]);
 if(!g)return act.error?<Notice error={act.error}/>:<p className="sub">{t('common.loading')}</p>;
 const cur=g.cycle.currency||'LYD';
 const open=b=>b.cells.length===1?onOpenSegment?.(b.cells[0]):onOpenSegments?.(b.cells);
 return <section className="gh-page" aria-labelledby="gh-h">
  <div className="sb-head"><div><h2 id="gh-h">{t('gh.title',{year:g.cycle.year})}</h2><p className="sub">{t('gh.intro')}</p></div>{onFinal&&c.hasFinal?<button type="button" className="ghost small" onClick={onFinal}>{t('fp.open')}</button>:null}</div>
  <div className="gh-grid" role="list">{g.rows.map(r=><div key={r.key} className="gh-row" role="listitem">
   <Box box={r.total} cur={cur} total onOpen={open} role={session.role}/>{r.parts.map(p=><Box key={p.cells.join()} box={p} cur={cur} onOpen={open} role={session.role}/>)}</div>)}</div>
  {g.waiting!==null&&g.waiting!==undefined?<p className="gh-next" role="status">{g.waiting?<><strong>{t(g.waiting===1?'gh.wait.one':'gh.wait.n',{n:g.waiting,who:t('gh.who.'+(session.role==='Admin'?'Admin':'CCO'))})}</strong>
   {onApprovals?<button type="button" className="primary" onClick={onApprovals}>{t(session.role==='Admin'?'gh.goTower':'gh.goApprovals')} <ArrowRight size={16} aria-hidden="true"/></button>:null}</>
   :<span className="sub">{t('gh.wait.none')}</span>}</p>:null}
 </section>;
}
