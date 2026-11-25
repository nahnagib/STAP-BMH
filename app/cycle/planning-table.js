'use client';
// The six-column planning table (§13) — one reusable component for every level. Columns 1–5 are read-only
// references (actuals, closed, system forecast); column 6 is the manager plan, editable only by the scope owner in
// an editable state. Every saved number is recomputed by the server; the table only previews.
import {Fragment,useEffect,useMemo,useState} from 'react';
import {useT} from '../i18n.js';
import {useUnsavedChanges} from '../ux.js';
import {Chip,Flags,Notice,Num,useAction,download} from './common.js';

const COLS=['actual2024','actual2025','ytd','closed','forecast'];
const colYear={actual2024:-3,actual2025:-2,ytd:-1,closed:-1,forecast:0};
function Metric({x,mode,cycle}){
 if(!x)return <span className="na">—</span>;
 if(mode==='volume')return <Num v={x.volume} kind="volume" cycle={cycle}/>;
 if(mode==='asp')return <Num v={x.asp} cycle={cycle}/>;
 return <div className="metric-cell"><Num v={x.value} cycle={cycle}/>{mode==='all'?<small><Num v={x.volume} kind="volume" cycle={cycle}/> · <Num v={x.asp} cycle={cycle}/></small>:null}</div>;
}
export function BalanceBar({b,cycle,unit}){
 const {t,num}=useT();if(!b)return null;
 const pct=Math.max(0,Math.min(100,Number(b.completion||0)));
 return <div className={'balance-bar balance-'+b.status} role="status" aria-live="polite">
  <div className="balance-figures">
   <div><span>{t('balance.assigned')}</span><Num v={b.assigned} cycle={cycle}/></div>
   <div><span>{t('balance.distributed')}</span><Num v={b.distributed} cycle={cycle}/></div>
   <div><span>{t('balance.remaining')}</span><strong><Num v={b.remaining} cycle={cycle}/></strong></div>
   <div><span>{t('balance.completion')}</span>{b.completion===null?t('common.na'):`${num(b.completion,1)}%`}</div>
   <div><span>{t('balance.referenceAsp')}</span><Num v={b.referenceAsp} cycle={cycle}/></div>
   <div><span>{t('balance.plannedAsp')}</span><Num v={b.plannedAsp} cycle={cycle}/></div>
   {b.volume?<div><span>{t('matrix.volume')} ({unit})</span><Num v={b.volume.remaining} kind="volume" cycle={cycle}/></div>:null}
   <Chip kind="balance" value={b.status}/>
  </div>
  <div className="balance-track" aria-hidden="true"><div style={{width:pct+'%'}}/></div>
 </div>;
}
function Explain({api,cycleId,member,onClose}){
 const {t,date,num}=useT(),act=useAction(),[d,setD]=useState(null);
 useEffect(()=>{act.run(async()=>setD(await api(`cycles/${cycleId}/forecasts/${member}`)));},[member]);
 const e=d?.line?.explanation;
 const row=(k,v)=>v===undefined||v===null||v===''?null:<><dt>{t(k)}</dt><dd>{v}</dd></>;
 return <aside className="explain" role="dialog" aria-label={t('explain.title')}><div className="explain-head"><h3>{t('explain.title')}</h3><button className="ghost" onClick={onClose}>{t('common.close')}</button></div>
  <Notice error={act.error}/>
  {e?<dl className="facts">
   {row('explain.category',t('cat.'+e.category))}{row('explain.method',e.method)}{row('explain.cutoff',date(e.effectiveCutoff))}
   {e.lookback?row('explain.lookback',`${date(e.lookback.start)} – ${date(e.lookback.end)} (${e.lookback.days})`):null}
   {row('explain.daily',e.dailyAverage?.value&&num(e.dailyAverage.value))}{row('explain.decIndex',e.decIndex&&num(e.decIndex,4))}{row('explain.remainingDays',e.remainingDays)}
   {row('explain.closed',e.closed?.value&&num(e.closed.value))}{row('explain.baseYear',e.baseYear)}{row('explain.cagr',e.cagr&&`${num(Number(e.cagr)*100,4)}%`)}{row('explain.cmgr',e.cmgr&&`${num(Number(e.cmgr)*100,4)}%`)}
   {row('explain.grade',e.grade)}{row('explain.gradeWeight',e.gradeWeight&&num(e.gradeWeight,2))}{row('explain.joining',e.joining&&date(e.joining))}{row('explain.probationEnd',e.probationEnd&&date(e.probationEnd))}
   {row('explain.targetStart',e.targetStart&&date(e.targetStart))}{row('explain.effectiveMonths',e.effectiveMonths)}{row('explain.strength',e.strengthScore&&num(e.strengthScore,4))}
   {row('explain.remainingTarget',e.cell?.remaining&&num(e.cell.remaining))}
   {row('explain.seasonality',e.seasonality&&`${e.seasonality.level}${e.seasonality.lowConfidence?' ⚠':''}`)}{row('explain.config',e.configVersion)}
   {d.line.warnings?.length?<><dt>{t('explain.warnings')}</dt><dd><Flags list={d.line.warnings}/></dd></>:null}
  </dl>:null}
 </aside>;
}
export default function PlanningTable({api,cycleId,nodeId,onOpen}){
 const {t,num,date,company}=useT(),act=useAction();
 const [d,setD]=useState(null),[cell,setCell]=useState(null),[draft,setDraft]=useState({}),[mode,setMode]=useState('value'),[q,setQ]=useState(''),[cat,setCat]=useState('');
 const [sort,setSort]=useState(null),[expanded,setExpanded]=useState({}),[preview,setPreview]=useState(null),[explain,setExplain]=useState(null);
 const load=async(cellId=cell)=>{const r=await api(`cycles/${cycleId}/scopes/${nodeId}${cellId?'?cell='+cellId:''}`);setD(r);setCell(r.cell);setDraft({});setPreview(null);return r;};
 useEffect(()=>{act.run(()=>load(null));setExpanded({});},[nodeId]);
 const dirty=Object.keys(draft).length>0;useUnsavedChanges(dirty);
 const cy=d?.cycle,year=n=>(d?Number((cy.effectiveCutoff||'2026').slice(0,4))+1+n:'');
 const rows=useMemo(()=>{
  if(!d)return [];let r=d.rows.filter(x=>!q||x.name.toLowerCase().includes(q.toLowerCase())).filter(x=>!cat||x.member?.category===cat);
  if(sort){const k=sort.key,v=x=>Number(k==='plan'?(draft[x.id]?.value??x.plan?.value):x.columns[k]?.value)||0;r=[...r].sort((a,b)=>(v(a)-v(b))*sort.dir);}
  return r;
 },[d,q,cat,sort,draft]);
 if(!d)return <Notice error={act.error}/>;
 const edit=(id,k,v)=>setDraft(x=>({...x,[id]:{...(x[id]||{}),[k]:v}}));
 // saved decimals come as 6-place strings; show them at the cycle's precision without losing exactness
 const trim=(s,dp)=>{if(s===null||s===undefined||s==='')return '';const [i,f='']=String(s).split('.');let k=f;while(k.length>dp&&k.endsWith('0'))k=k.slice(0,-1);return k?`${i}.${k}`:i;};
 const planOf=x=>draft[x.id]?.value!==undefined?draft[x.id].value:trim(x.plan?.value,cy.moneyDecimals);
 const aspOf=x=>draft[x.id]?.asp!==undefined?draft[x.id].asp:trim(x.plan?.asp,cy.moneyDecimals);
 const save=()=>act.run(async()=>{
  const r=Object.entries(draft).map(([child,x])=>{const row=d.rows.find(y=>y.id===child);return {child,value:(x.value??row.plan?.value??'')===''?null:(x.value??row.plan?.value),asp:(x.asp??row.plan?.asp)||null,justification:x.justification??row.plan?.justification??null};});
  await api(`cycles/${cycleId}/scopes/${nodeId}/allocations`,{method:'POST',data:{cell,version:d.scope?.version??1,rows:r}});await load();},t('common.saved'));
 const runAssist=method=>act.run(async()=>setPreview(await api(`cycles/${cycleId}/scopes/${nodeId}/assist`,{method:'POST',data:{cell,method}})));
 const applyPreview=()=>{const nd={...draft};for(const r of preview.rows)nd[r.child]={...(nd[r.child]||{}),value:r.value??''};setDraft(nd);setPreview(null);};
 const toggle=async id=>{if(expanded[id]){setExpanded(x=>{const y={...x};delete y[id];return y;});return;}const r=await api(`cycles/${cycleId}/scopes/${id}?cell=${cell}`);setExpanded(x=>({...x,[id]:r.rows}));};
 const exportCsv=()=>download(`plan-${d.node.name}.csv`,[[t('col.name'),...COLS.flatMap(k=>[t('col.'+k,{y:year(colYear[k])})+' '+t('mode.value'),t('mode.volume'),t('mode.asp')]),t('col.plan',{y:year(0)}),t('mode.volume'),t('mode.asp'),t('col.variance')],
  ...d.rows.map(x=>[x.name,...COLS.flatMap(k=>[x.columns[k].value,x.columns[k].volume,x.columns[k].asp]),x.plan?.value,x.plan?.volume,x.plan?.asp,x.variance.vsForecast])]);
 const th=(k,label)=><th scope="col" className={'col-'+k}><button className="sort" onClick={()=>setSort(s=>({key:k,dir:s?.key===k?-s.dir:-1}))}>{label}</button></th>;
 const cellLabel=x=>`${company(x.company)} ${x.channel}`;
 const just=x=>draft[x.id]?.justification??x.plan?.justification??'';
 const line=(x,depth=0,readOnly=false)=><Fragment key={x.id+depth}><tr className={'depth-'+depth}>
   <th scope="row" className="name-col"><div className="name-cell" style={{paddingInlineStart:depth*16}}>
    {x.hasChildren?<button className="expander" aria-expanded={!!expanded[x.id]} aria-label={x.name} onClick={()=>toggle(x.id)}>{expanded[x.id]?'▾':'▸'}</button>:null}
    <span>{x.name}</span><small className="sub">{t('node.'+x.type)}{x.member?.category?` · ${x.member.category}`:''}{x.member?.grade?` · ${x.member.grade}`:''}{x.teamLeader===null&&x.type==='TEAM'?` · ${t('wf.none')} ${t('wf.teamLeader')}`:''}</small>
    {x.scopeStatus?<Chip kind="scope" value={x.scopeStatus}/>:null}<Flags list={x.member?.warnings?.filter(w=>['PROVISIONAL','HIRE_DATE_INFERRED','EXTREME_GROWTH','FALLBACK_CMGR','CMGR_FALLBACK_FLAT'].includes(w))}/>
   </div></th>
   {COLS.map(k=><td key={k} className={'col-'+k}><Metric x={x.columns[k]} mode={mode} cycle={cy}/></td>)}
   <td className="col-plan">{d.editable&&!readOnly&&depth===0?<div className="plan-edit">
     <input aria-label={t('col.plan',{y:year(0)})+' '+x.name} inputMode="decimal" value={planOf(x)} onChange={e=>edit(x.id,'value',e.target.value)} className={draft[x.id]?'changed':''}/>
     <input aria-label={t('alloc.planAsp')+' '+x.name} inputMode="decimal" className="asp-input" placeholder={t('mode.asp')} value={aspOf(x)} onChange={e=>edit(x.id,'asp',e.target.value)}/>
    </div>:<Metric x={x.plan} mode={mode} cycle={cy}/>}</td>
   <td className="col-var"><Num v={x.variance.vsForecastPct} kind="pct"/><small className="sub"> / <Num v={x.variance.growthVsClosedPct} kind="pct"/></small></td>
   <td className="col-actions">{x.member?<button className="ghost" onClick={()=>setExplain(x.member.id)}>{t('explain.title')}</button>:null}{x.hasChildren&&onOpen&&depth===0?<button className="ghost" onClick={()=>onOpen(x.id)}>{t('alloc.open')}</button>:null}</td>
  </tr>
  {depth===0&&d.editable&&(x.justificationRequired||draft[x.id]?.justification!==undefined||(draft[x.id]?.value!==undefined&&x.columns.forecast.value))?<tr className="just-row"><td colSpan={9}><label>{t('alloc.justification')} — {x.name}<input value={just(x)} onChange={e=>edit(x.id,'justification',e.target.value)} placeholder={t('alloc.justificationNeeded',{pct:cy.varianceJustificationPct})}/></label></td></tr>:null}
  {(expanded[x.id]||[]).map(c=>line(c,depth+1,true))}</Fragment>;
 return <section className="panel planning-table">
  <div className="panel-head"><h2>{d.parent?<button className="link" onClick={()=>onOpen?.(d.parent.id)}>{d.parent.name}</button>:null}{d.parent?' / ':''}{d.node.name}</h2>
   <div className="toolbar">{d.scope?<Chip kind="scope" value={d.scope.status}/>:null}{dirty?<span className="chip chip-warn">{t('common.unsaved')}</span>:null}</div></div>
  <div className="panel-body stack">
   <Notice error={act.error} message={act.message}/>
   {d.cycle.provisional?<div className="notice warn">{t('common.provisional')}: {t('col.ytdThrough',{date:date(d.cycle.effectiveCutoff)})}</div>:null}
   {d.node.owner?.delegated?<p className="sub">{t('alloc.delegated',{name:d.node.owner.name||''})}</p>:null}
   {!d.editable?<p className="sub">{t('alloc.readOnly')}</p>:null}
   <div className="toolbar">
    {d.cells.length>1?<label>{t('alloc.cell')} <select value={cell} onChange={e=>act.run(()=>load(e.target.value))}>{d.cells.map(x=><option key={x.id} value={x.id}>{cellLabel(x)}</option>)}</select></label>:<span className="chip">{cellLabel(d.cells[0])}</span>}
    <div className="segmented" role="group">{['value','volume','asp','all'].map(m=><button key={m} aria-pressed={mode===m} className={mode===m?'active':''} onClick={()=>setMode(m)}>{m==='all'?t('common.all'):t('mode.'+m)}</button>)}</div>
    <input type="search" aria-label={t('common.search')} placeholder={t('common.search')} value={q} onChange={e=>setQ(e.target.value)}/>
    <select aria-label={t('explain.category')} value={cat} onChange={e=>setCat(e.target.value)}><option value="">{t('explain.category')}: {t('common.all')}</option>{['A','B','C'].map(c=><option key={c} value={c}>{t('cat.'+c)}</option>)}</select>
    <button className="ghost" onClick={exportCsv}>{t('common.export')}</button>
   </div>
   {d.balance?<BalanceBar b={d.balance} cycle={cy} unit={d.balance.unit}/>:null}
   {d.editable?<div className="toolbar assist"><span>{t('assist.title')}:</span>{['USE_FORECAST','PROPORTIONAL_FORECAST','PROPORTIONAL_HISTORY','EQUAL','RESET','CLEAR'].map(m=><button key={m} className="ghost" disabled={act.busy} onClick={()=>m==='RESET'?setDraft({}):runAssist(m)}>{t('assist.'+m)}</button>)}</div>:null}
   {preview?<div className="notice"><p>{t('assist.preview')} — {t('assist.'+preview.method)}</p><ul>{preview.rows.map(r=><li key={r.child}>{r.name}: <Num v={r.current} cycle={cy}/> → <strong><Num v={r.value} cycle={cy}/></strong></li>)}</ul>
    <button className="primary" onClick={applyPreview}>{t('assist.apply')}</button> <button className="ghost" onClick={()=>setPreview(null)}>{t('common.cancel')}</button></div>:null}
   <div className="table-wrap sticky"><table className="six-col">
    <thead><tr><th scope="col" className="name-col">{t('col.name')}</th>{COLS.map(k=>th(k,<>{t('col.'+k,{y:year(colYear[k])})}{k==='ytd'?<small> {t('col.ytdThrough',{date:date(cy.effectiveCutoff)})}</small>:null}</>))}{th('plan',t('col.plan',{y:year(0)}))}<th scope="col">{t('col.variance')} / {t('col.growth')}</th><th scope="col"><span className="sr-only">{t('col.actions')}</span></th></tr></thead>
    <tbody><tr className="total-row">{(()=>{const x=d.node;return <><th scope="row" className="name-col">{x.name} · {t('matrix.total')}</th>{COLS.map(k=><td key={k}><Metric x={x.columns[k]} mode={mode} cycle={cy}/></td>)}<td><Metric x={x.plan} mode={mode} cycle={cy}/></td><td><Num v={x.variance.vsForecastPct} kind="pct"/></td><td/></>;})()}</tr>
     {rows.map(x=>line(x))}</tbody>
   </table></div>
   {d.editable?<div className="toolbar"><button className="primary" disabled={act.busy||!dirty} onClick={save}>{t('alloc.save')}</button><button className="ghost" disabled={!dirty} onClick={()=>setDraft({})}>{t('common.cancel')}</button></div>:null}
  </div>
  {explain?<Explain api={api} cycleId={cycleId} member={explain} onClose={()=>setExplain(null)}/>:null}
 </section>;
}
