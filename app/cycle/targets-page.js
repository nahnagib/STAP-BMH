'use client';
// UX redesign slice 9 (D-94): Monthly Targets (Director / Senior Manager / Manager) and My Target (Salesperson),
// after the CEO approves. The Excel-style info block and monthly split of slice 4 (xl-blocks.js) plus a 12-month bar
// chart, for my whole scope and for each of my people; a salesperson sees only their own target, this month and
// their history. Every figure is the server's (GET targets, targets/:node = the finalized monthly_target rows);
// nothing is computed here. Before finalization the page says who still has to approve (CCO → CFO → CEO line).
import {apiUrl,fileName} from '../net.js';
import {useEffect,useMemo,useState} from 'react';
import {Lock} from 'lucide-react';
import {useT} from '../i18n.js';
import {Chip,Notice,useAction,py} from './common.js';
import {KvTable,MonthTable} from './xl-blocks.js';
import {Amount,ExecLine} from './approval-bits.js';
import {lydPlain,lydShort,printName} from '../../lib/format.mjs';
import {printPage,PrintHead} from '../ux.js';
import {D,fixed} from '../../lib/engine/decimal.mjs';
import {targetsLock,thisMonthOf} from '../../lib/ux/flow.mjs';

// 12 bars, one per month; the exact figure on hover; the current month marked.
function MonthBars({months,cur,hi}){
 const {t}=useT(),vals=months.map(m=>m.value===null?0:Number(m.value)),max=Math.max(1,...vals);
 return <figure className="mt-chart"><figcaption>{t('mt.chart')}</figcaption>
  <div className="mt-bars" role="img" aria-label={months.map(m=>`${t('month.'+m.month)} ${m.value===null?t('common.na'):lydPlain(m.value)} ${cur}`).join(', ')}>
   {months.map((m,i)=><div key={m.month} className={'mt-bar'+(hi===m.month?' hi':'')} title={`${t('month.'+m.month)}: ${m.value===null?t('common.na'):lydPlain(m.value)+' '+cur}`}>
    <span className="mt-val" dir="ltr">{m.value===null?'—':lydShort(m.value)}</span>
    <span className="mt-col"><span style={{height:`${vals[i]/max*100}%`}}/></span>
    <small>{t('month.'+m.month)}</small></div>)}
  </div></figure>;
}
// The headline figures and the sheet (info block + chart + monthly split) of one person or scope.
function Sheet({v,current,exportBtn=null}){
 const {t,num,company,grade}=useT(),cy=v.cycle,cur=cy.currency,vdp=cy.volumeDecimals;
 const fmt=(x,p=cy.moneyDecimals)=>x===null||x===undefined?t('common.na'):num(fixed(D(x),p),p);
 const now=thisMonthOf(current,v.months),i=v.info;
 const kv=[['plan',<bdi>{i.plan}</bdi>],['year',<bdi dir="ltr">{i.year}</bdi>],['company',company(i.company)],['channel',i.channel],
  ['level',i.grade?`${t('node.'+i.level)} · ${grade(i.grade)}`:t('node.'+i.level)],['owner',i.owner?<bdi>{i.owner}</bdi>:'—'],['status',<Chip kind="status" value={i.status}/>]];
 return <div className="mt-sheet">
  <div className="mt-heads">
   <div className="mt-head"><span>{t('mt.annual')}</span><strong><Amount v={v.total.value} cur={cur}/> <small>{cur}</small></strong></div>
   {now?<div className="mt-head"><span>{t(current.kind==='this'?'mt.thisMonth':'mt.firstMonth',{month:`${t('month.'+now.month)} ${i.year}`})}</span><strong><Amount v={now.value} cur={cur}/> <small>{cur}</small></strong></div>:null}
   <div className="mt-head"><span>{t('mt.volume')}</span><strong>{v.total.volume===null?<span title={t('mt.volumeNA')}>{t('common.na')}</span>:<span className="n">{fmt(v.total.volume,vdp)}</span>} <small>{v.unit}</small></strong></div>
   <div className="mt-head"><span>{t('mt.asp')}</span><strong>{v.total.asp===null?<span title={t(v.total.mixedUnits?'mt.aspMixed':'mt.aspNA')}>{t('common.na')}</span>:<span className="n">{fmt(v.total.asp,2)}</span>}</strong></div>
   {exportBtn}
  </div>
  <div className="xl-top mt-top"><KvTable rows={kv} label={t('split.info.title')}/><MonthBars months={v.months} cur={cur} hi={now?.month}/></div>
  <section className="xl-months"><h3>{t('split.month.title')}</h3>
   <MonthTable months={v.months} total={v.total} unit={v.unit} cur={cur} fmt={fmt} vdp={vdp} hi={now?.month}/></section>
 </div>;
}
// Before the CEO approves: why there is nothing yet and who still has to approve.
function Locked({locked}){
 const {t}=useT(),l=targetsLock(locked);
 return <section className="mt-locked" role="status">
  <h2><Lock size={20} aria-hidden="true"/> {t('mt.lock.title')}</h2>
  <p>{t(l.key,{stage:l.stage?t('stage.'+l.stage):''})}{l.holders.length?<> · <bdi>{l.holders.join(', ')}</bdi></>:null}</p>
  <ExecLine executive={locked.executive} status={locked.status}/>   {/* who still has to approve, named */}
 </section>;
}
function useExport(api,cycleId,role){
 const {t,locale}=useT(),act=useAction();
 const run=(node=null)=>act.run(async()=>{const q=new URLSearchParams({lang:locale,...(node?{node}:{})});
  const res=await fetch(apiUrl(`cycles/${cycleId}/targets/export?${q}`),{headers:role?{'x-stap-role':role}:{}});
  if(!res.ok)throw Error((await res.json().catch(()=>({}))).error||t('mt.exportFailed'));
  const url=URL.createObjectURL(await res.blob()),a=document.createElement('a');a.href=url;a.download=fileName('STAP-monthly-targets.xlsx');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
 return {run,act};
}
const keyOf=x=>x.id+'|'+x.cell;
// Monthly Targets: my whole scope (per company-channel) and each of my people.
export function MonthlyTargets({api,data,session}){
 const {t,company,grade}=useT(),act=useAction(),c=data.cycle,[o,setO]=useState(null),[sel,setSel]=useState(null),[v,setV]=useState(null),[q,setQ]=useState('');
 const ex=useExport(api,c.id,session.role);
 useEffect(()=>{act.run(async()=>{const r=await api(`cycles/${c.id}/targets`);setO(r);if(r.finalized)setSel(r.scopes[0]||r.people[0]||null);});},[c.id]);
 useEffect(()=>{if(!sel)return;act.run(async()=>setV(await api(`cycles/${c.id}/targets/${sel.id}?cell=${sel.cell}`)));},[sel&&keyOf(sel)]);
 const groups=useMemo(()=>{const m=new Map(),needle=q.trim().toLowerCase();
  for(const p of o?.people||[]){if(needle&&!p.name.toLowerCase().includes(needle))continue;const k=p.under?.id||'-';if(!m.has(k))m.set(k,{name:p.under?.name||'—',type:p.under?.type,list:[]});m.get(k).list.push(p);}
  return [...m.values()];},[o,q]);
 if(!o)return <Notice error={act.error}/>;
 if(!o.finalized)return <div className="mt"><h2 className="xl-title">{t('mt.title')}</h2><Locked locked={o.locked}/></div>;
 if(!o.scopes.length&&!o.people.length)return <p>{t('mt.none')}</p>;
 // D-95: the Admin and the executives see the whole group (server: targets.mjs GROUP, seesAll)
 const all=o.scopes.some(s=>s.type==='GROUP');
 const cur=o.cycle.currency,pick=x=>setSel(x),on=x=>sel&&keyOf(sel)===keyOf(x);
 const item=(x,label,sub,annual)=><li key={keyOf(x)}><button type="button" className={'mt-item'+(on(x)?' on':'')} aria-current={on(x)?'true':undefined} onClick={()=>pick(x)}>
  <span className="mt-name"><bdi>{label}</bdi>{sub?<small>{sub}</small>:null}</span>{annual?<Amount v={annual} cur={cur}/>:null}</button></li>;
 return <div className="mt">
  <div className="mt-bar-head"><h2 className="xl-title">{t('mt.title')}</h2>
   <button className="ghost" disabled={ex.act.busy} onClick={()=>ex.run()}>{t('mt.export')}</button>
   <button className="ghost" onClick={()=>printPage(printName({year:o.cycle.year??c.planningYear,segment:sel?`${sel.company||''}-${sel.channel||''}`:null,owner:sel?.name||null}))}>{t('sv.print')}</button></div>
  <PrintHead plan={c.name} version={c.currentVersion} segments={sel?`${company(sel.company)} ${sel.channel}`:''} owner={sel?.type==='GROUP'?t('mt.group'):sel?.name||''} status={t('status.'+c.status)} user={session?.user?.name}/>
  <Notice error={act.error||ex.act.error}/>
  <div className="mt-layout">
   <nav className="mt-list" aria-label={t(all?'mt.peopleAll':'mt.people')}>
    {o.scopes.length?<><h3>{t(all?'mt.scopeAll':'mt.scope')}</h3><ul>{o.scopes.map(s=>item(s,s.type==='GROUP'?t('mt.group'):s.name,`${company(s.company)} ${s.channel}`,null))}</ul></>:null}
    <h3>{t(all?'mt.peopleAll':'mt.people')} <small className="sub">({o.people.length})</small></h3>
    {o.people.length>8?<input type="search" className="mt-search" placeholder={t('mt.search')} aria-label={t('mt.search')} value={q} onChange={e=>setQ(e.target.value)}/>:null}
    {groups.map(g=><div key={g.name+g.type} className="mt-group">{groups.length>1?<h4><bdi>{g.name}</bdi></h4>:null}
     <ul>{g.list.map(p=>item(p,p.name,[p.grade?grade(p.grade):null,`${company(p.company)} ${p.channel}`].filter(Boolean).join(' · '),p.annual.value))}</ul></div>)}
   </nav>
   <div className="mt-main">{v&&sel&&v.id===sel.id&&v.cell===sel.cell?<>
    <h3 className="mt-who"><bdi>{v.id==='group'?`${t('mt.group')} · ${company(v.info.company)} ${v.info.channel}`:v.name}</bdi></h3>
    <Sheet v={v} current={o.current}/></>:null}</div>
  </div>
 </div>;
}
// My Target (Salesperson): my annual target, this month's target and my history. Nothing else.
export function MyTarget({api,data,session}){
 const {t,company}=useT(),act=useAction(),c=data.cycle,[o,setO]=useState(null),[views,setViews]=useState([]),[mine,setMine]=useState(null);
 const ex=useExport(api,c.id,session.role);
 useEffect(()=>{act.run(async()=>{const r=await api(`cycles/${c.id}/targets`);setO(r);setMine(await api(`cycles/${c.id}/mine`));
  if(r.finalized)setViews(await Promise.all(r.people.map(p=>api(`cycles/${c.id}/targets/${p.id}?cell=${p.cell}`))));});},[c.id]);
 if(!o)return <Notice error={act.error}/>;
 const y=o.cycle.year;
 const history=mine?.rows?.length?<section className="mt-history"><h3>{t('my.history')}</h3>
  {mine.rows.map((x,i)=><table key={i} className="xl-kv"><tbody>
   {mine.rows.length>1?<tr><th scope="row">{t('split.info.company')}</th><td>{company(x.company)} {x.channel}</td></tr>:null}
   <tr><th scope="row">{t('kpi.actual2025',{y:py(t,c.period,y-2)})}</th><td><Amount v={x.history.actual2025} cur={o.cycle.currency}/></td></tr>
   <tr><th scope="row">{t('kpi.ytd',{y:py(t,c.period,y-1)})}</th><td><Amount v={x.history.ytd} cur={o.cycle.currency}/></td></tr>
   <tr><th scope="row">{t('kpi.closed',{y:py(t,c.period,y-1)})}</th><td><Amount v={x.history.closed} cur={o.cycle.currency}/></td></tr>
   {x.forecast!==undefined?<tr><th scope="row">{t('kpi.forecast',{y:py(t,c.period,y)})}</th><td><Amount v={x.forecast} cur={o.cycle.currency}/></td></tr>:null}
  </tbody></table>)}</section>:null;
 return <div className="mt mt-my">
  <h2 className="xl-title">{t('my.title')}</h2>
  <Notice error={act.error||ex.act.error}/>
  {!o.finalized?<Locked locked={o.locked}/>
   :views.map((v,i)=><Sheet key={v.id+v.cell} v={v} current={o.current} exportBtn={i===0?<button className="ghost mt-export" disabled={ex.act.busy} onClick={()=>ex.run()}>{t('mt.export')}</button>:null}/>)}
  {history}
 </div>;
}
