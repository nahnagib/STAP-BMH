'use client';
// Target allocation for one scope (§13, §16; layout D-71): full width, a breadcrumb scope switcher, one labelled input
// per row (Value by default, Volume on request, always at the scope's ASP), a sticky live summary and Total row,
// amber sanity warnings, Auto-fill with a preview and a sticky action bar. Rows are the scope's direct children only
// (a Director sees teams, D-72); a level with an empty manager / Team Leader slot is edited only while acting for it
// (D-73). The Value total is the only hard rule (D-75): a rounding leftover up to the cycle's absorb limit goes to the
// largest row on save; volume, variance and empty slots are flags. Top-down (D-76): a scope never waits for the
// levels below it.
// Every figure shown while typing is a preview from the same engine functions the server uses (lib/engine); saved
// and submitted values are always recomputed on the server.
import {Fragment,useEffect,useRef,useState} from 'react';
import {useT} from '../i18n.js';
import {useUnsavedChanges} from '../ux.js';
import {Chip,Flags,Notice,useAction,download,ConfirmButton,py} from './common.js';
import {D,fixed,cmp,absD,mul,div} from '../../lib/engine/decimal.mjs';
import {variance,planFromInput,planWarnings} from '../../lib/engine/calc.mjs';
import {balance,proportional} from '../../lib/engine/reconcile.mjs';

const COLS=['actual2024','actual2025','ytd','closed','forecast'];
const colYear={actual2024:-3,actual2025:-2,ytd:-1,closed:-1,forecast:0};
const OPTIONAL=['actual2024','actual2025','ytd','vsClosed','status'];   // D-78: hidden by default, under Columns
const AUTOFILL=['USE_FORECAST','PROPORTIONAL_FORECAST','PROPORTIONAL_HISTORY','EQUAL','CLEAR'];
const SHOWN_FLAGS=['PROVISIONAL','HIRE_DATE_INFERRED','EXTREME_GROWTH','FALLBACK_CMGR','CMGR_FALLBACK_FLAT'];
const dec=s=>s===null||s===undefined||s===''?null:typeof s==='bigint'?s:D(s);
// Typing: digits and one decimal point, at most dp decimals; shown with thousands separators (always LTR digits).
const clean=(s,dp)=>{let x=String(s).replace(/[^\d.]/g,'');const i=x.indexOf('.');if(i>=0)x=x.slice(0,i+1)+x.slice(i+1).replace(/\./g,'').slice(0,dp);return x;};
const group=s=>{if(s===''||s===null||s===undefined)return '';const [i,f]=String(s).split('.');const g=(i||'0').replace(/^0+(?=\d)/,'').replace(/\B(?=(\d{3})+(?!\d))/g,',');return f!==undefined?`${g}.${f}`:g;};
const defaultHidden=()=>[...OPTIONAL];

function NumberInput({value,onChange,dp,label,changed,warn}){
 const ref=useRef(null),caret=useRef(null);
 // keep the caret after the same digit while separators are inserted
 useEffect(()=>{const el=ref.current;if(caret.current===null||!el||document.activeElement!==el)return;let n=0,pos=0;const s=el.value;while(pos<s.length&&n<caret.current){if(/[\d.]/.test(s[pos]))n++;pos++;}el.setSelectionRange(pos,pos);caret.current=null;});
 return <input ref={ref} dir="ltr" inputMode="decimal" aria-label={label} className={'num-input'+(changed?' changed':'')+(warn?' warn':'')} value={group(value)}
  onChange={e=>{const el=e.target;caret.current=el.value.slice(0,el.selectionStart).replace(/[^\d.]/g,'').length;onChange(clean(el.value,dp));}}/>;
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
function Menu({label,children}){
 const ref=useRef(null);
 return <details className="menu" ref={ref}><summary>{label} ▾</summary><div className="menu-pop" onClick={e=>{if(e.target.closest('[data-close]'))ref.current.open=false;}}>{children}</div></details>;
}
export default function PlanningTable({api,cycleId,nodeId,onOpen,onTab,roots=[]}){
 const {t,num,date,company,locale}=useT(),act=useAction();
 const [d,setD]=useState(null),[cell,setCell]=useState(null),[draft,setDraft]=useState({}),[mode,setMode]=useState('value'),[q,setQ]=useState('');
 const [preview,setPreview]=useState(null),[explain,setExplain]=useState(null),[hidden,setHidden]=useState([]),[comment,setComment]=useState({}),[take,setTake]=useState('');
 const load=async(cellId=cell)=>{const r=await api(`cycles/${cycleId}/scopes/${nodeId}${cellId?'?cell='+cellId:''}`);setD(r);setCell(r.cell);setDraft({});setPreview(null);setComment({});setTake('');return r;};
 useEffect(()=>{act.run(()=>load(null));setMode('value');},[nodeId]);
 useEffect(()=>{setHidden(defaultHidden());},[]);
 const changed=Object.keys(draft).length,dirty=changed>0;useUnsavedChanges(dirty);
 if(!d)return <Notice error={act.error}/>;
 const cy=d.cycle,dp=cy.moneyDecimals??2,vdp=cy.volumeDecimals??2,asp=dec(d.scopeAsp),cur=cy.currency,unit=d.balance?.unit||d.cells.find(x=>x.id===cell)?.unit||'';
 const year=n=>Number((cy.effectiveCutoff||'2026').slice(0,4))+1+n;
 const yl=n=>py(t,cy.period,year(n));   // labels carry the plan period (D-82)
 const cellRef=d.cells.find(x=>x.id===cell)||d.cells[0],cellLabel=`${company(cellRef.company)} ${cellRef.channel}`;
 const fmt=(x,p=dp)=>x===null||x===undefined?'—':num(fixed(dec(x),p),p);
 const pctTxt=x=>x===null||x===undefined?'—':`${cmp(x,0n)>0?'+':''}${num(fixed(x,1),1)}%`;
 // Live figures of a row: the draft (typed value, or volume at the scope ASP) else the saved plan.
 const live=x=>{const r=draft[x.id];
  if(!r||r.raw===undefined)return {value:dec(x.plan?.value),volume:dec(x.plan?.volume),typed:null,changed:!!r};
  if(r.raw==='')return {value:null,volume:null,typed:r.typed,changed:true};
  try{const p=planFromInput(r.typed==='volume'?{volume:r.raw}:{value:r.raw},asp,{moneyDecimals:dp});return {value:p.value,volume:p.volume,typed:r.typed,changed:true};}
  catch{return {value:null,volume:null,typed:r.typed,changed:true,error:true};}};
 const balOf=dr=>d.balance?balance({assigned:d.balance.assigned===null?null:{value:dec(d.balance.assigned),volume:dec(d.balance.volume?.assigned??null)},
  children:d.rows.map(x=>{const l=dr(x);return {value:l.value,volume:l.volume,unit};}),referenceAsp:asp,tolerance:cy.tolerance?.value??'0.01',volumeTolerance:cy.tolerance?.volume??'0'}):null;
 const bal=balOf(live);
 const warnsOf=(x,l)=>planWarnings({value:l.value,volume:l.volume,typed:l.typed||'value',forecast:x.columns.forecast.value,closed:x.columns.closed.value,lastVolume:x.columns.closed.volume??x.columns.actual2025.volume},d.planWarning);
 const inputOf=x=>{const r=draft[x.id];if(r&&r.raw!==undefined&&r.typed===mode)return r.raw;const l=live(x);const v=mode==='volume'?l.volume:l.value;return v===null?'':fixed(v,mode==='volume'?vdp:dp);};
 const edit=(id,patch)=>setDraft(x=>({...x,[id]:{...(x[id]||{}),...patch}}));
 const save=()=>act.run(async()=>{
  const rows=Object.entries(draft).map(([child,r])=>{const row=d.rows.find(y=>y.id===child),j=r.justification??row.plan?.justification??null;
   if(r.raw===undefined)return {child,value:row.plan?.value??null,justification:j};
   if(r.raw==='')return {child,value:null};
   return r.typed==='volume'?{child,volume:r.raw,justification:j}:{child,value:r.raw,justification:j};});
  const r=await api(`cycles/${cycleId}/scopes/${nodeId}/allocations`,{method:'POST',data:{cell,version:d.scope?.version??1,rows}});await load();
  if(r?.absorbed)act.setMessage(t('alloc.rounding.done',{amount:fmt(r.absorbed.amount),cur,name:r.absorbed.name}));},t('common.saved'));
 const submit=()=>act.run(async()=>{const r=await api(`cycles/${cycleId}/scopes/${nodeId}/submit`,{method:'POST',data:{version:d.scope?.version,planVersion:d.cycle.planVersion,referenceVersion:d.cycle.referenceVersion}});await load();
  if(r?.status==='APPROVED')act.setMessage(t('alloc.autoApproved',{role:t('node.'+(d.node.slot?.by||'DIRECTOR'))}));},t('rev.submitted'));
 const acting=(id,action,name,role)=>act.run(async()=>{await api(`cycles/${cycleId}/scopes/${id}/acting`,{method:'POST',data:{action}});
  if(action==='start'&&id!==nodeId)onOpen?.(id);else await load();},action==='start'?t('alloc.acting.started',{role,name}):t('alloc.acting.stopped',{name}));
 const runAssist=method=>act.run(async()=>setPreview(await api(`cycles/${cycleId}/scopes/${nodeId}/assist`,{method:'POST',data:{cell,method}})));
 // Apply drafted values and say right away how they compare with the target (no surprise "over-allocated").
 const applyValues=(values,label)=>{const nd={...draft};for(const [id,v] of Object.entries(values))nd[id]={...(nd[id]||{}),raw:v===null?'':fixed(v,dp),typed:'value'};
  setDraft(nd);setMode('value');setPreview(null);setTake('');
  const b=balOf(x=>nd[x.id]?.raw!==undefined?{value:dec(nd[x.id].raw||null),volume:null}:{value:dec(x.plan?.value),volume:null});
  if(b?.assigned!==null&&b?.assigned!==undefined&&label){const diff=absD(b.remaining);act.setMessage(t(b.ok?'autofill.after.ok':cmp(b.remaining,0n)<0?'autofill.after.over':'autofill.after.under',{name:label,total:fmt(b.distributed),diff:fmt(diff)}));}
  else act.setMessage(t('alloc.fix.done'));};
 const previewName=m=>m==='SCALE'?t('alloc.fix.scale'):t('assist.'+m);
 const applyPreview=()=>applyValues(Object.fromEntries(preview.rows.map(r=>[r.child,dec(r.value)])),previewName(preview.method));
 // One-click fixes: scale every filled row so the total matches the target, or move the difference onto one row.
 const scaleToFit=()=>{const filled=d.rows.filter(x=>live(x).value!==null);const p=proportional(bal.assigned,filled.map(x=>live(x).value),dp);
  setPreview({method:'SCALE',rows:filled.map((x,i)=>({child:x.id,name:x.name,value:p.values[i],current:live(x).value}))});};   // preview first (D-78)
 const takeFrom=id=>{const x=d.rows.find(r=>r.id===id),v=(live(x).value??0n)+bal.remaining;
  if(v<0n){act.setError(t('alloc.fix.negative',{name:x.name}));return;}applyValues({[id]:v},null);};
 const exportCsv=()=>download(`plan-${d.node.name}.csv`,[[t('col.name'),...COLS.flatMap(k=>[t('col.'+k,{y:yl(colYear[k])})+' '+t('mode.value'),t('mode.volume')]),t('col.plan',{y:yl(0)}),t('mode.volume'),t('mode.asp'),t('col.variance')],
  ...d.rows.map(x=>[x.name,...COLS.flatMap(k=>[x.columns[k].value,x.columns[k].volume]),x.plan?.value,x.plan?.volume,x.plan?.asp,x.variance.vsForecast])]);
 const shown=COLS.filter(k=>!hidden.includes(k)),showVc=!hidden.includes('vsClosed'),showSt=!hidden.includes('status'),span=1+shown.length+3+(showVc?1:0)+(showSt?1:0);
 const rows=d.rows.filter(x=>!q||x.name.toLowerCase().includes(q.toLowerCase()));
 const kind=d.summary.childType||'EMPLOYEE_ASSIGNMENT',leafScope=kind==='EMPLOYEE_ASSIGNMENT';
 const metric=x=>mode==='volume'?x?.volume:x?.value,mp=mode==='volume'?vdp:0;
 const slot=d.node.slot||{},roleName=s=>t('alloc.role.'+s.actingAs);
 const hint=!d.editable?(slot.empty&&!slot.acting?t('alloc.acting.readOnly',{slot:t('alloc.slot.'+slot.actingAs)}):t('alloc.hint.readOnly')):t(leafScope?'alloc.hint.leaf':'alloc.hint.teams',{cell:cellLabel});
 const absorbLimit=dec(cy.tolerance?.absorb??'1');
 // D-75: nothing to split → no gap line; a leftover within the absorb limit is rounding, put on the largest row on save
 const rounding=bal&&bal.remaining!==null&&!bal.ok&&cmp(absD(bal.remaining),absorbLimit)<=0,gap=bal&&!bal.ok&&!rounding;
 const over=bal&&bal.status==='OVER_ALLOCATED',pctNum=bal?.completion===null||bal?.completion===undefined?0:Number(fixed(bal.completion,2));
 const anyPlan=d.rows.some(x=>live(x).value!==null),totalPlan=bal&&anyPlan?bal.distributed:null,totalVar=variance(totalPlan,dec(d.node.columns.forecast.value)).pct,totalGrowth=variance(totalPlan,dec(d.node.columns.closed.value)).pct;
 const gapPct=bal&&bal.assigned?fixed(absD(mul(div(bal.remaining,bal.assigned),D('100'))),1):null;
 const flagTip=x=>{const l=live(x);return t('alloc.flag.tip',{vsForecast:pctTxt(variance(l.value,dec(x.columns.forecast.value)).pct),vsClosed:pctTxt(variance(l.value,dec(x.columns.closed.value)).pct),y:yl(-1)});};
 const vlText=(w,x)=>t('warn.VOLUME_LOOKS_LIKE_VALUE',{volume:num(fixed(live(x).volume,0),0),unit,ratio:num(fixed(w.ratio,0),0),last:num(fixed(w.lastVolume,0),0)});


 // Why Submit is not possible yet (D-74): every reason at once, from the server (same check as Submit), plus unsaved
 // changes; reasons inside a level submitted with this one are grouped per level. Each line offers its fix.
 const blockersRaw=act.details?.problems||d.submit?.blockers||[];
 const cellName=b=>b.company?`${company(b.company)} ${b.channel}`:'';
 const pctOf=b=>b.pct===null||b.pct===undefined?'—':num(fixed(D(b.pct),1),1);
 const reasonText=b=>{switch(b.code){
  case 'NOT_RECONCILED':return t('block.'+b.direction,{cell:cellName(b),amount:fmt(b.amount),cur,pct:pctOf(b)});
  case 'NO_ASSIGNED_TARGET':return t('block.NO_ASSIGNED_TARGET',{cell:cellName(b),parent:b.parent?.name||''});
  case 'MISSING_ALLOCATION':return t('block.MISSING_ALLOCATION',{cell:cellName(b),name:b.name||''});
  case 'ACT_AS_FIRST':return t('block.ACT_AS_FIRST',{name:b.name||''});
  case 'STAGE':return t('block.STAGE',{status:t('status.'+b.status)});
  case 'ALREADY_SUBMITTED':return t('block.ALREADY_SUBMITTED',{status:t('scope.'+b.status)});
  default:return b.messages?.[locale]||(t('block.'+b.code)!=='block.'+b.code?t('block.'+b.code):b.message);}};
 const fixBtn=(label,fn)=><button className="ghost small" disabled={act.busy} onClick={fn}>{label}</button>;
 const fixOf=b=>{
  if(b.code==='NOT_RECONCILED'&&b.cell===cell&&d.editable&&anyPlan)return fixBtn(t('block.fix.scale'),scaleToFit);
  if(b.cell&&b.cell!==cell&&b.code==='NOT_RECONCILED')return fixBtn(t('block.fix.openCell',{cell:cellName(b)}),()=>act.run(()=>load(b.cell)));
  if(b.code==='NO_ASSIGNED_TARGET'&&b.parent?.id)return fixBtn(t('alloc.openName',{name:b.parent.name}),()=>onOpen?.(b.parent.id));
  if(b.code==='ACT_AS_FIRST'&&slot.canAct)return fixBtn(t('alloc.slot.act.'+slot.actingAs),()=>acting(nodeId,'start',d.node.name,roleName(slot)));
  return null;};
 // Things to check (D-75): never blocking, shown apart from the blockers.
 const flagList=d.submit?.flags||[];
 const flagText=f=>t('flag2.'+f.code,{name:f.name||'',cell:cellName(f),amount:f.code==='VOLUME_DIFFERS'?fmt(f.amount,vdp):fmt(f.amount),cur,pct:f.pct===null||f.pct===undefined?'—':pctTxt(D(f.pct)).replace('%',''),basis:f.basis?t('flag2.basis.'+f.basis):''});
 const groups=new Map(),top=[];
 for(const b of blockersRaw){if(b.within){if(!groups.has(b.within.id))groups.set(b.within.id,{id:b.within.id,name:b.within.name,items:[]});groups.get(b.within.id).items.push(b);}else top.push(b);}
 const groupText=g=>{const p=[],miss=g.items.filter(b=>b.code==='MISSING_ALLOCATION').length;if(miss)p.push(t('block.g.missing',{n:miss}));
  for(const b of g.items.filter(b=>b.code==='NOT_RECONCILED'))p.push(t(b.direction==='OVER'?'block.g.over':'block.g.under',{amount:fmt(b.amount),cur}));
  if(g.items.some(b=>b.code==='NO_ASSIGNED_TARGET'))p.push(t('block.g.noTarget'));
  return t('block.group',{name:g.name,items:p.join(' · ')});};
 const groupFix=g=>{const s=d.rows.find(r=>r.id===g.id)?.slot;
  if(g.items.some(b=>b.code==='NO_ASSIGNED_TARGET'))return null;   // fill that team's row on this page
  if(s?.empty&&s.canAct&&!s.acting)return fixBtn(t('alloc.slot.act.'+s.actingAs),()=>acting(g.id,'start',g.name,roleName(s)));
  return fixBtn(t('block.fix.open'),()=>onOpen?.(g.id));};
 const liveGap=dirty&&gap?[{code:'NOT_RECONCILED',direction:over?'OVER':'UNDER',amount:absD(bal.remaining),pct:gapPct,cell}]:[];
 const items=[...(dirty?[{code:'UNSAVED'}]:[]),...liveGap,...top.filter(b=>!(liveGap.length&&b.code==='NOT_RECONCILED'&&b.cell===cell))],nBlock=items.length+groups.size;
 const showCheck=!!d.submit&&!(blockersRaw.length===1&&blockersRaw[0].code==='NOT_OWNER');
 const canSubmit=d.editable&&nBlock===0;
 const steps=d.steps&&d.steps.below.total>0?d.steps:null;
 // Who splits a row and where it stands, under its name (D-78); an empty slot offers "Act as" as a button.
 const byRole=s=>t('node.'+(s?.by||'DIRECTOR'));
 const rowStatus=x=>{const s=x.slot;if(!x.isScope)return null;const st=x.scopeStatus||'NOT_STARTED';
  if(s?.empty&&st==='APPROVED')return <small className="row-status ok">✓ {t('alloc.autoApproved',{role:byRole(s)})}</small>;
  if(s?.empty&&s.acting)return <small className="row-status">{t('alloc.slot.actingBy',{name:s.acting.name||'',role:roleName(s)})} · {t('scope.'+st)}</small>;
  if(s?.empty)return <small className="row-status">{t('alloc.slot.'+s.actingAs)}{s.canAct?<button className="small act-btn" disabled={act.busy} onClick={()=>acting(x.id,'start',x.name,roleName(s))}>{t('alloc.slot.act.'+s.actingAs)}</button>:null}</small>;
  return <small className="row-status">{s?.holder?<bdi>{s.holder}</bdi>:null}{s?.holder?' · ':''}{t('scope.'+st)}{['SUBMITTED','APPROVED'].includes(st)?' ✓':''}</small>;};
 const flagReason=w=>w.basis==='FORECAST'?t('flag.reasonForecast',{pct:pctTxt(w.pct),y:yl(0)}):t('flag.reasonClosed',{pct:pctTxt(w.pct),y:yl(-1)});
 const statusCell=x=>{const s=x.slot;if(!x.isScope)return null;
  return <div className="status-cell"><Chip kind="scope" value={x.scopeStatus||'NOT_STARTED'}/>
   {x.childBalance?.status==='OVER_ALLOCATED'?<span className="chip chip-warn">{t('balance.OVER_ALLOCATED')}</span>:null}
   <small className="sub">{s?.empty?(s.acting?t('alloc.slot.actingBy',{name:s.acting.name||'',role:roleName(s)}):t('alloc.slot.'+s.actingAs)):s?.holder?t('alloc.slot.splitBy',{name:s.holder}):''}</small></div>;};
 const line=x=>{
  const l=live(x),warns=warnsOf(x,l),flags=(x.member?.warnings||[]).filter(f=>SHOWN_FLAGS.includes(f));
  const far=warns.some(w=>w.code==='ABOVE'||w.code==='BELOW'),vlike=warns.find(w=>w.code==='VOLUME_LOOKS_LIKE_VALUE');
  const vf=variance(l.value,dec(x.columns.forecast.value)).pct,vc=variance(l.value,dec(x.columns.closed.value)).pct;
  const childOver=x.childBalance?.status==='OVER_ALLOCATED',s=x.slot;
  const sub=x.isScope?null:[x.member?.grade&&t('grade.'+x.member.grade),x.member?.category&&t('cat.'+x.member.category)].filter(Boolean).join(' · ');
  const far2=warns.filter(w=>w.code==='ABOVE'||w.code==='BELOW');
  const note=draft[x.id]?.justification??x.plan?.justification??'';
  return <Fragment key={x.id}>
   <tr className={vlike||childOver?'has-warn':''}>
    <th scope="row" className="name-col"><div className="name-cell">
     <div className="name-text">{x.hasChildren&&onOpen?<button className="link" onClick={()=>onOpen(x.id)}><bdi>{x.name}</bdi> ›</button>:<bdi>{x.name}</bdi>}{sub?<small className="sub">{sub}</small>:null}{rowStatus(x)}</div>
     {x.member?<button className="link small" onClick={()=>setExplain(x.member.id)}>{t('alloc.why')}</button>:null}
    </div></th>
    {shown.map(k=><td key={k} className={'n col-'+k} title={x.columns[k]?.value??''}>{fmt(metric(x.columns[k]),mp)}</td>)}
    <td className="col-plan">{d.editable?<>
      <NumberInput value={inputOf(x)} dp={mode==='volume'?vdp:dp} changed={l.changed} warn={!!vlike} label={`${t('alloc.planCol',{y:yl(0),unit:mode==='volume'?unit:cur})} · ${x.name}`} onChange={v=>edit(x.id,{raw:v,typed:mode})}/>
      <small className="derived">{mode==='volume'?t('alloc.derivedValue',{v:fmt(l.value),cur}):t('alloc.derivedVolume',{v:fmt(l.volume,vdp),unit})}</small></>
     :<><span className="n">{fmt(mode==='volume'?l.volume:l.value,mode==='volume'?vdp:dp)}</span>{l.value!==null?<small className="derived">{mode==='volume'?t('alloc.derivedValue',{v:fmt(l.value),cur}):t('alloc.derivedVolume',{v:fmt(l.volume,vdp),unit})}</small>:null}</>}</td>
    <td className="n">{pctTxt(vf)}</td>
    {showVc?<td className="n">{pctTxt(vc)}</td>:null}
    <td className="col-flag">{far2.map((w,i)=><span key={i} className="flag-icon" tabIndex={0} role="img" aria-label={flagReason(w)} data-tip={flagReason(w)}>⚠</span>)}
     {vlike?<span className="flag-icon" tabIndex={0} role="img" aria-label={vlText(vlike,x)} data-tip={vlText(vlike,x)}>⚠</span>:null}
     {childOver?<span className="flag-icon" tabIndex={0} role="img" aria-label={t('balance.OVER_ALLOCATED')} data-tip={t('warn.childOver',{distributed:fmt(x.childBalance.distributed),over:fmt(-dec(x.childBalance.remaining))})}>⚠</span>:null}
     {flags.length?<span className="info-icon" tabIndex={0} role="img" aria-label={flags.map(f=>t('flag.'+f)).join(', ')} data-tip={flags.map(f=>t('flag.'+f)).join(' · ')}>ⓘ</span>:null}
     {d.editable?<button className="link small comment-btn" data-tip={note?t('alloc.hasComment',{text:note}):t('alloc.addComment')} aria-label={t('alloc.addComment')} onClick={()=>setComment(c=>({...c,[x.id]:!c[x.id]}))}>{note?'💬':'✎'}</button>:note?<span className="info-icon" tabIndex={0} data-tip={t('alloc.hasComment',{text:note})}>💬</span>:null}</td>
    {showSt?<td className="col-status">{statusCell(x)}</td>:null}
   </tr>
   {vlike?<tr className="warn-row"><td colSpan={span}><div className="warn-text">
    <span>⚠ {vlText(vlike,x)}<button className="link small" onClick={()=>{edit(x.id,{raw:draft[x.id]?.raw??'',typed:'value'});setMode('value');}}>{t('warn.switchToValue')}</button></span>
   </div></td></tr>:null}
   {d.editable&&comment[x.id]?<tr className="just-row"><td colSpan={span}><label>{t('alloc.comment')} — <bdi>{x.name}</bdi>
    <input value={note} onChange={e=>edit(x.id,{justification:e.target.value})}/></label></td></tr>:null}
  </Fragment>;};

 // One scope selector (D-78): the top scopes, the path, this scope and the levels below it that have their own split.
 const scopeOpts=[],seenOpt=new Set(),addOpt=(id,name,depth)=>{if(!seenOpt.has(id)){seenOpt.add(id);scopeOpts.push({id,name,depth});}};
 roots.filter(r=>r.id!==nodeId&&!d.path.some(p=>p.id===r.id)).forEach(r=>addOpt(r.id,r.name,0));
 d.path.forEach((p,i)=>addOpt(p.id,p.name,i));addOpt(nodeId,d.node.name,d.path.length);
 d.rows.filter(x=>x.hasChildren).forEach(x=>addOpt(x.id,x.name,d.path.length+1));
 const sent=['SUBMITTED','UNDER_REVIEW','APPROVED','LOCKED'].includes(d.scope?.status),autoOk=slot.empty&&d.scope?.status==='APPROVED';
 const todo=d.editable&&bal?.assigned!==null&&bal?.assigned!==undefined?t('alloc.todo',{amount:fmt(bal.assigned),cur,n:d.rows.length,kind:t('alloc.kind.'+kind)}):autoOk?null:sent?t('alloc.todo.sent.'+d.scope.status):hint;
 return <section className="alloc">
  {slot.empty&&slot.acting?.mine?<div className="acting-banner" role="status">
   <span>ⓘ {t('alloc.acting.banner',{role:roleName(slot),name:d.node.name,date:date(slot.acting.since)})}</span>
   <span className="grow"/>
   <ConfirmButton className="ghost" label={t('alloc.acting.stop',{role:roleName(slot)})} confirm={t('alloc.acting.stopConfirm',{name:d.node.name})} disabled={act.busy||dirty} onConfirm={()=>acting(nodeId,'stop',d.node.name,roleName(slot))}/>
  </div>:null}
  <header className="alloc-head">
   <div className="alloc-nav">
    {d.path.at(-1)?<button className="link back" onClick={()=>onOpen?.(d.path.at(-1).id)}>← {t('alloc.backTo',{name:d.path.at(-1).name})}</button>:null}
    <span className="grow"/>
    <label className="scope-pick">{t('alloc.scopePath')}
     <select value={nodeId} onChange={e=>e.target.value&&e.target.value!==nodeId&&onOpen?.(e.target.value)}>{scopeOpts.map(o=><option key={o.id} value={o.id}>{'\u00a0\u00a0'.repeat(o.depth)+o.name}</option>)}</select></label>
    {d.cells.length>1?<select aria-label={t('alloc.cell')} value={cell} onChange={e=>{const v=e.target.value;act.run(()=>load(v));}}>{d.cells.map(x=><option key={x.id} value={x.id}>{company(x.company)} {x.channel}</option>)}</select>:<span className="crumb">{cellLabel}</span>}
   </div>
   <div className="alloc-title"><h2><bdi>{d.node.name}</bdi></h2>{d.scope?<Chip kind="scope" value={d.scope.status}/>:null}</div>
   <p className="todo">{todo??''}{slot.empty&&!slot.acting&&slot.canAct?<button className="small act-btn" disabled={act.busy} onClick={()=>acting(nodeId,'start',d.node.name,roleName(slot))}>{t('alloc.slot.act.'+slot.actingAs)}</button>:null}</p>
   {slot.empty&&d.scope?.status==='APPROVED'?<p className="row-status ok">✓ {t('alloc.autoApproved',{role:byRole(slot)})}</p>:null}
   {steps?<ol className="steps" aria-label={t('alloc.scopePath')}>
    <li className={steps.own.done?'done':'current'}>{t('steps.split',{kind:t('alloc.kind.'+kind)})}{steps.own.done?' ✓':''}</li>
    <li aria-hidden="true">→</li>
    <li className={steps.below.done===steps.below.total?'done':steps.own.done?'current':''}>{t('steps.below',{kind:t('alloc.kind.'+(steps.below.childType||kind)),done:steps.below.done,total:steps.below.total})}{steps.below.done===steps.below.total?' ✓':''}</li>
   </ol>:null}
  </header>
  <Notice error={act.error} message={act.message}/>
  {cy.provisional?<div className="notice warn">{t('common.provisional')}: {t('col.ytdThrough',{date:date(cy.effectiveCutoff)})}</div>:null}

  <div className="alloc-summary" role="status" aria-live="polite">
   {d.noTarget?<div className="no-target">⚠ {d.noTarget.parent?<>{t('alloc.noTarget',{parent:d.noTarget.parent.name})} <button className="link" onClick={()=>onOpen?.(d.noTarget.parent.id)}>{t('alloc.openName',{name:d.noTarget.parent.name})} ›</button></>:t('alloc.noTargetNoParent')}</div>
   :bal?<>
    <div className="summary-figures">
     <div className="fig"><span>{t('balance.assigned')}</span><strong className="n">{fmt(bal.assigned)}</strong></div>
     <div className="fig"><span>{t('balance.distributed')}</span><strong className="n">{fmt(bal.distributed)}</strong></div>
     <div className={'fig'+(over?' bad':bal.ok?' good':'')}><span>{t('balance.remaining')}</span><strong className="n">{fmt(bal.remaining)}</strong></div>
     <div className="fig"><span>{t('balance.completion')}</span><strong className="n">{bal.completion===null?'—':`${num(fixed(bal.completion,1),1)}%`}</strong></div>
     <div className={'alloc-progress'+(over?' over':bal.ok?' full':'')} role="img" aria-label={`${num(pctNum,1)}%`}><span style={{width:Math.min(100,pctNum)+'%'}}/></div>
    </div>
    {bal.ok||rounding?<div className="gap-line ok"><span>✓ {t(d.editable?'alloc.sum.ok':'alloc.sum.match')}</span>{rounding?<small className="sub">{t('alloc.rounding.pending',{amount:fmt(bal.remaining),cur})}</small>:null}</div>:null}
    {gap?<div className={'gap-line '+(over?'over':'under')}>
     <span>{`${over?'⚠':'ⓘ'} ${t(over?'alloc.sum.over':'alloc.sum.under',{amount:fmt(absD(bal.remaining)),cur,pct:gapPct===null?'—':num(gapPct,1)})}`}</span>
     {d.editable&&anyPlan?<span className="fixes">
      <button className="ghost" disabled={act.busy} onClick={scaleToFit}>{t('alloc.fix.scale')}</button>
      <label className="take">{over?t('alloc.fix.takeFrom'):t('alloc.fix.putOn')} <select value={take} onChange={e=>{const v=e.target.value;setTake(v);if(v)takeFrom(v);}}><option value="">{t('alloc.fix.choose')}</option>{d.rows.filter(x=>live(x).value!==null||!over).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
     </span>:null}
    </div>:null}</>:null}
   <div className="summary-controls">
    <div className="segmented" role="radiogroup" aria-label={t('alloc.enter')}><span className="sub">{t('alloc.enter')}:</span>
     {['value','volume'].map(m=><button key={m} role="radio" aria-checked={mode===m} className={mode===m?'active':''} disabled={m==='volume'&&asp===null} title={m==='volume'&&asp!==null?t('alloc.asp',{asp:num(fixed(asp,2),2),cur,unit}):undefined} onClick={()=>setMode(m)}>{m==='value'?t('alloc.enterValue',{cur}):t('alloc.enterVolume',{unit})}</button>)}</div>
    <span className="grow"/>
    {d.editable?<Menu label={t('alloc.autofill')}><p className="sub">{t('alloc.autofillFor',{n:d.rows.length})}</p>
     {AUTOFILL.map(m=><button key={m} data-close className="menu-item" disabled={act.busy} onClick={()=>runAssist(m)}><strong>{t('assist.'+m)}</strong><small>{t('autofill.'+m,{y:yl(-1)})}</small></button>)}</Menu>:null}
    <Menu label={t('alloc.columns')}>{OPTIONAL.map(k=><label key={k} className="menu-check"><input type="checkbox" checked={!hidden.includes(k)} onChange={e=>setHidden(h=>e.target.checked?h.filter(x=>x!==k):[...h,k])}/> {k==='vsClosed'?t('alloc.vsClosed',{y:yl(-1)}):k==='status'?t('col.status'):t('col.'+k,{y:yl(colYear[k])})}</label>)}</Menu>
    <input type="search" className="search" aria-label={t('common.search')} placeholder={t('common.search')} value={q} onChange={e=>setQ(e.target.value)}/>
    <button className="ghost" onClick={exportCsv}>{t('common.export')}</button>
   </div>
  </div>

  {preview?<div className="panel autofill-preview"><div className="panel-head"><h3>{t('autofill.previewTitle',{name:previewName(preview.method)})}</h3></div><div className="panel-body">
   <p className="sub">{t('assist.preview')}</p>
   <table className="mini"><thead><tr><th>{t('col.name')}</th><th className="n">{t('autofill.current')}</th><th className="n">{t('autofill.new')}</th></tr></thead>
    <tbody>{preview.rows.map(r=><tr key={r.child}><td><bdi>{r.name}</bdi></td><td className="n">{fmt(r.current)}</td><td className="n"><strong>{fmt(r.value)}</strong></td></tr>)}</tbody></table>
   <div className="actions"><button className="primary" onClick={applyPreview}>{t('assist.apply')}</button><button className="ghost" onClick={()=>setPreview(null)}>{t('common.cancel')}</button></div>
  </div></div>:null}

  <div className="alloc-table-wrap"><table className="alloc-table">
   <thead><tr><th scope="col" className="name-col">{t('alloc.rowKind.'+kind)}</th>
    {shown.map(k=><th key={k} scope="col" className="n">{t('col.'+k,{y:yl(colYear[k])})}{k==='ytd'?<small className="sub"> {t('col.ytdThrough',{date:date(cy.effectiveCutoff)})}</small>:null}</th>)}
    <th scope="col" className="col-plan">{t('alloc.planCol',{y:yl(0),unit:mode==='volume'?unit:cur})}</th><th scope="col" className="n">{t('alloc.vsForecast')}</th>{showVc?<th scope="col" className="n">{t('alloc.vsClosed',{y:yl(-1)})}</th>:null}<th scope="col" className="col-flag">{t('col.flag')}</th>{showSt?<th scope="col">{t('col.status')}</th>:null}</tr></thead>
   <tbody>
    <tr className="total-row"><th scope="row" className="name-col">{t('alloc.total')} · {d.rows.length}</th>
     {shown.map(k=><td key={k} className="n">{fmt(metric(d.node.columns[k]),mp)}</td>)}
     <td className="col-plan n">{mode==='volume'?fmt(anyPlan?bal?.volume?.distributed??null:null,vdp):fmt(totalPlan)}</td><td className="n">{pctTxt(totalVar)}</td>{showVc?<td className="n">{pctTxt(totalGrowth)}</td>:null}
     <td/>{showSt?<td>{bal?<Chip kind="balance" value={bal.status}/>:null}</td>:null}</tr>
    {rows.map(x=>line(x))}
   </tbody></table></div>

  {showCheck?<section className={'submit-check '+(nBlock?'blocked':'ready')} aria-live="polite">
   {nBlock?<><h3>{act.details?.problems?t('block.refused'):t('block.title',{n:nBlock})}</h3><ul>
    {items.map((b,i)=><li key={'t'+i}><span>{b.code==='UNSAVED'?t('block.UNSAVED'):reasonText(b)}</span>{b.code==='UNSAVED'?fixBtn(t('block.fix.save'),save):fixOf(b)}</li>)}
    {[...groups.values()].map(g=><li key={g.id}><span><bdi>{groupText(g)}</bdi></span>{groupFix(g)}</li>)}
   </ul></>:<p>✓ {t('block.ready')}</p>}
  </section>:null}
  {flagList.length?<details className="flags-check"><summary>ⓘ {t('flags.title',{n:flagList.length})}</summary><p className="sub">{t('flags.note')}</p>
   <ul>{flagList.map((f,i)=><li key={i}><bdi>{flagText(f)}</bdi></li>)}</ul></details>:null}
  {d.editable?<div className="alloc-actions">
   <span className="grow">{dirty?<span className="chip chip-warn">{t('alloc.unsavedN',{n:changed})}</span>:<span className="sub">{t('alloc.allSaved')}</span>}{nBlock?<small className="sub"> · {t('block.tooltip',{n:nBlock})}</small>:null}</span>
   <button className="ghost" disabled={!dirty||act.busy} onClick={()=>setDraft({})}>{t('common.cancel')}</button>
   <button disabled={!dirty||act.busy} onClick={save}>{t('alloc.saveDraft')}</button>
   <span title={nBlock?t('block.tooltip',{n:nBlock}):undefined}><ConfirmButton label={t('rev.submit')} confirm={t('rev.confirmSubmit',{name:d.node.name})} disabled={!canSubmit||act.busy} onConfirm={submit}/></span>
  </div>:null}
  {explain?<Explain api={api} cycleId={cycleId} member={explain} onClose={()=>setExplain(null)}/>:null}
 </section>;
}
