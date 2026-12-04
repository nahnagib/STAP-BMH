'use client';
// Split my target (split-redesign, D-100) — the same screen for Director, Senior Manager, Manager and Team Leader;
// only the rows change. D-119: the plan is made in VOLUME — the editable cell is Target Volume; Target Value =
// volume × the row's ASP 2027 is shown next to it (preview here, recomputed on the server) and every comparison is in
// value. Top to bottom: title + breadcrumb, one progress bar per company-channel I own with "Fill for
// me", the table of my direct reports (one row per person × segment with ONE 2027 plan column, SPLIT_CLEANUP Part 1), the monthly trend,
// and the bottom bar (Cancel · why sending is blocked · Submit). Clicking a name opens that level read-only
// (drill-down; the server checks the subtree). Every figure is the server's; while typing the page previews with the
// shared engine functions and asks the server for the months (POST split/:node/preview). Saved values are recomputed
// on the server (CLAUDE.md rule 1).
import {apiUrl,fileName} from '../net.js';
import {useEffect,useRef,useState} from 'react';
import {useT} from '../i18n.js';
import {useUnsavedChanges,useConfirm,printPage,PrintHead} from '../ux.js';
import {printName} from '../../lib/format.mjs';
import {Notice,useAction} from './common.js';
import {D,fixed,cmp,absD,mul,div,sum,round} from '../../lib/engine/decimal.mjs';
import {variance,planWarnings} from '../../lib/engine/calc.mjs';
import {balance} from '../../lib/engine/reconcile.mjs';
import {barState,splitHeading} from '../../lib/ux/flow.mjs';
import MonthlyTrend from './monthly-trend.js';
import {Explain} from './planning-table.js';
import {lydShort} from '../../lib/format.mjs';

const AUTOFILL=['ACCEPT_PROGNOSIS','MANUAL','HISTORY','EQUAL'];   // VOLUME_PLAN Part 7 (D-128): exactly these four, in this order
const dec=s=>s===null||s===undefined||s===''?null:typeof s==='bigint'?s:D(s);
const txt=x=>typeof x==='bigint'?fixed(x,6):x;   // engine decimals (preview) and server strings alike
const clean=(s,dp)=>{let x=String(s).replace(/[^\d.]/g,'');const i=x.indexOf('.');if(i>=0)x=x.slice(0,i+1)+x.slice(i+1).replace(/\./g,'').slice(0,dp);return x;};
const group=s=>{if(s===''||s===null||s===undefined)return '';const [i,f]=String(s).split('.');const g=(i||'0').replace(/^0+(?=\d)/,'').replace(/\B(?=(\d{3})+(?!\d))/g,',');return f!==undefined?`${g}.${f}`:g;};

function NumberInput({value,onChange,dp,label,onNegative,disabled}){
 const ref=useRef(null),caret=useRef(null);
 useEffect(()=>{const el=ref.current;if(caret.current===null||!el||document.activeElement!==el)return;let n=0,pos=0;const s=el.value;while(pos<s.length&&n<caret.current){if(/[\d.]/.test(s[pos]))n++;pos++;}el.setSelectionRange(pos,pos);caret.current=null;});
 return <input ref={ref} dir="ltr" inputMode="decimal" aria-label={label} className="xl-in" value={group(value)} disabled={disabled} onFocus={e=>e.target.select()}
  onChange={e=>{const el=e.target;if(/[-−]/.test(el.value))onNegative?.();caret.current=el.value.slice(0,el.selectionStart).replace(/[^\d.]/g,'').length;onChange(clean(el.value,dp));}}/>;
}
function Menu({label,children,disabled}){
 const ref=useRef(null);
 return <details className={'menu'+(disabled?' disabled':'')} ref={ref}><summary aria-disabled={disabled||undefined}>{label} ▾</summary><div className="menu-pop" onClick={e=>{if(e.target.closest('[data-close]'))ref.current.open=false;}}>{children}</div></details>;
}

// D-101: the seasonality of one row (person / team) in one company-channel: 12 months in %, the live total, Save only
// when it is 100.00 (within the configured tolerance), Reset to default, Cancel. Read-only below my level.
// SPLIT_CLEANUP Part 3: "Fill for me" — the server suggests the %s (system, same as last year, 3-year average, equal,
// copy from a row or the segment); the panel shows old → new first, Apply saves them like the Save button.
const SEASON_FILL=['SYSTEM','SAME_2026','AVG_3Y','EQUAL'];
function SeasonPanel({row,start,cells,cellName,months,tolerance,editable,busy,onSave,onReset,onClose,onDraft,onFill,others,year}){
 const {t,num}=useT();
 const [fp,setFp]=useState(null),[copyFrom,setCopyFrom]=useState(null);
 const first=start&&row.cells[start]?start:cells.find(c=>row.cells[c.id])?.id,[cell,setCell]=useState(first);
 const s=row.cells[cell]?.season,[vals,setVals]=useState(()=>s?.pcts||[]);
 useEffect(()=>{setVals(row.cells[cell]?.season?.pcts||[]);setFp(null);setCopyFrom(null);},[cell,row.key]);
 const runFill=async(method,from=null)=>{const r=await onFill(cell,method,from);if(r)setFp({...r,old:vals.map(v=>v===''?'0':v)});};
 const applyFill=()=>{const p=fp.pcts;setVals(p);setFp(null);setCopyFrom(null);onSave(cell,p);};
 const fillName=m=>t('sv.sfill.'+m,{y:year-1,y0:year-3});
 useEffect(()=>{onDraft?.(cell,vals);},[vals,cell]);
 const cents=v=>Math.round(Number(v||0)*100),total=vals.reduce((a,v)=>a+cents(v),0),tol=Math.round(Number(tolerance||0)*100);
 const bad=vals.find(v=>v!==''&&(!/^\d{1,3}(\.\d{0,2})?$/.test(String(v))||Number(v)>100));
 const ok=!bad&&Math.abs(total-10000)<=tol;
 const why=bad!==undefined?t('sv.season.why.value'):!ok?t('sv.season.why.total',{total:num(total/100,2)}):'';
 return <div className="panel sv-season" role="dialog" aria-label={t('sv.season.title',{name:row.name})}>
  <div className="panel-head"><h3>{t('sv.season.title',{name:row.name})}</h3>
   {s?.custom?<span className="chip chip-info">{t('sv.season.custom')}</span>:<span className="chip chip-muted">{t('sv.season.src.'+(s?.source||'SYSTEM'))}</span>}</div>
  <div className="panel-body">
   {cells.filter(c=>row.cells[c.id]).length>1?<div className="seg" role="tablist">{cells.filter(c=>row.cells[c.id]).map(c=><button key={c.id} type="button" role="tab" aria-selected={c.id===cell} className={c.id===cell?'active':''} onClick={()=>setCell(c.id)}>{cellName(c.id)}</button>)}</div>:<p className="sub">{cellName(cell)}</p>}
   {editable?<div className="sv-season-fill"><Menu label={t('sv.sfill.label')} disabled={busy}>{SEASON_FILL.map(m=><button key={m} type="button" data-close className="menu-item" onClick={()=>runFill(m)}><strong>{fillName(m)}</strong><small>{t('sv.sfill.hint.'+m,{y:year-1})}</small></button>)}
     <button type="button" data-close className="menu-item" onClick={()=>{setCopyFrom('');setFp(null);}}><strong>{t('sv.sfill.COPY')}</strong><small>{t('sv.sfill.hint.COPY')}</small></button></Menu>
    {copyFrom!==null?<label className="sv-copy-from">{t('sv.sfill.copyFrom')} <select value={copyFrom} onChange={e=>{setCopyFrom(e.target.value);if(e.target.value)runFill('COPY',e.target.value);}}>
     <option value="">{t('sv.sfill.pick')}</option><option value="SEGMENT">{t('sv.sfill.segment',{cell:cellName(cell)})}</option>{others(cell).map(o=><option key={o.node} value={o.node}>{o.name}</option>)}</select></label>:null}</div>:null}
   {fp?<div className="sv-fill-preview" role="region" aria-label={t('sv.sfill.preview',{name:fillName(fp.method)})}>
    <p><strong>{t('sv.sfill.preview',{name:fillName(fp.method)})}</strong></p>
    {fp.fallback?<p className="notice warn" role="status">{t('sv.sfill.fallback',{cell:cellName(cell)})}</p>:null}
    <table className="xl-mini"><thead><tr><th scope="col">{t('split.col.month')}</th><th scope="col" className="n">{t('sv.sfill.old')}</th><th scope="col" className="n">{t('sv.sfill.new')}</th></tr></thead>
     <tbody>{months.map(m=><tr key={m}><th scope="row">{t('month.'+m)}</th><td className="n sub">{num(fp.old[m-1],2)}</td><td className={'n'+(Number(fp.old[m-1])!==Number(fp.pcts[m-1])?' sv-changed':'')}><strong>{num(fp.pcts[m-1],2)}</strong></td></tr>)}</tbody>
     <tfoot><tr><th scope="row">{t('alloc.total')}</th><td/><td className="n"><strong>{num(fp.pcts.reduce((a,v)=>a+Math.round(Number(v)*100),0)/100,2)}</strong></td></tr></tfoot></table>
    <div className="actions"><button type="button" className="primary" disabled={busy} onClick={applyFill}>{t('sv.fill.apply')}</button><button type="button" className="ghost" onClick={()=>{setFp(null);setCopyFrom(null);}}>{t('common.cancel')}</button></div>
   </div>:null}
   <table className="xl-mini"><thead><tr><th scope="col">{t('split.col.month')}</th><th scope="col" className="n">%</th><th scope="col" className="n">{t('sv.season.default')}</th></tr></thead>
    <tbody>{months.map(m=><tr key={m}><th scope="row">{t('month.'+m)}</th>
     <td className="n">{editable?<input className="xl-in sv-pct" dir="ltr" inputMode="decimal" aria-label={`${t('month.'+m)} %`} value={vals[m-1]??''} onFocus={e=>e.target.select()}
      onChange={e=>{const x=e.target.value.replace(/[^\d.]/g,'');setVals(v=>v.map((y,i)=>i===m-1?x:y));}}/>:num(vals[m-1],2)}</td>
     <td className="n sub">{num(s?.default?.[m-1],2)}</td></tr>)}</tbody>
    <tfoot><tr><th scope="row">{t('alloc.total')}</th><td className="n"><strong>{num(total/100,2)}</strong> {ok?<span className="xl-ok">{t('split.season.ok')}</span>:<span className="xl-bad">⚠</span>}</td><td/></tr></tfoot></table>
   {editable?<div className="actions">
    <button className="primary" disabled={!ok||busy} title={why||undefined} onClick={()=>onSave(cell,vals.map(v=>v===''?'0':v))}>{t('common.save')}</button>
    {why?<small className="send-why">{why}</small>:null}
    <button className="ghost" disabled={busy||!s?.custom} onClick={()=>onReset(cell)}>{t('sv.season.reset')}</button>
    <button className="ghost" onClick={onClose}>{t('common.cancel')}</button></div>
   :<div className="actions"><button className="ghost" onClick={onClose}>{t('common.close')}</button></div>}
  </div></div>;
}

// VOLUME_PLAN Part 6b: the history and prognosis columns, each cell three numbers: Value (bold) and under it
// "Volume UNIT · @ ASP". Across companies a volume is never added (N/A, D-122).
const HIST=[['actual2024',-3],['actual2025',-2],['closed',-1],['forecast',0]];
function Hist({x,unit,valueOnly=false}){
 const {t,num}=useT();if(!x||x.value===null||x.value===undefined)return <span className="sub">—</span>;
 const n0=v=>num(fixed(D(v),0),0);
 if(valueOnly)return <><span className="hc-v">{n0(x.value)}</span><small className="hc-s">{unit}</small></>;   // the Total across units: value only
 return <><span className="hc-v">{n0(x.value)}</span><small className="hc-s">{x.volume===null||x.volume===undefined?(x.mixedUnits?t('sv.mixedUnits'):'—'):<>{n0(x.volume)}{unit?' '+unit:''} · @ {num(fixed(D(x.asp??'0'),2),2)}</>}</small></>;
}
const seasonList=m=>Object.entries(m).map(([k,pcts])=>{const [child,cell]=k.split('|');return {child,cell,pcts:pcts===null?null:pcts.map(v=>v===''?'0':v)};});
// readOnly (Reviews, split-redesign Part 6): the same screen without editing, Send or the draft; `marks` (reviewMarks of
// the server's problems, node id → red | amber | path) colour the rows and add a "Problems only" filter.
export default function SplitScreen({api,cycleId,session,onGo,onSent,start=null,readOnly=false,marks=null,cell=null}){   // cell: one segment only (D-112)
 const {t,num,company,locale,date}=useT(),act=useAction(),rtl=locale==='ar';
 const [node,setNode]=useState(start),[d,setD]=useState(null),[draft,setDraft]=useState({}),[notes,setNotes]=useState({});
 const [q,setQ]=useState(''),[saving,setSaving]=useState(null),[trend,setTrend]=useState(null),[problemsOnly,setProblemsOnly]=useState(false);
 const [preview,setPreview]=useState(null),[season,setSeason]=useState(null),[seasonCell,setSeasonCell]=useState(null),[seasonDraft,setSeasonDraft]=useState(null);
 const [explain,setExplain]=useState(null);   // D-111: View calculation of a person's forecast
 const [seasonDrafts,setSeasonDrafts]=useState({}),[ask,setAsk]=useState(null),[actAsk,setActAsk]=useState(null);   // + D-103: act for a level without an owner   // D-102: seasonality kept on the screen after a send; the overwrite question
 const saveRef=useRef(null),[confirmUi,confirmDlg]=useConfirm(),[printing,setPrinting]=useState(false);
 // D-102: after a send, changes stay a draft on this screen (kept in this browser) until Submit
 const draftKey=id=>`stap.splitDraft.${cycleId}.${session?.user?.id||'-'}.${id}`;   // per person and view: never another user's draft
 const load=async(id=node)=>{const r=await api(`cycles/${cycleId}/split${id?'/'+id:''}${cell?'?cell='+cell:''}`);setD(r);setTrend(null);setPreview(null);setSeason(null);setSeasonDraft(null);setAsk(null);setActAsk(null);
  let kept=null;if(r.view?.sent&&r.view.editable){try{kept=JSON.parse(localStorage.getItem(draftKey(r.view.id))||'null');}catch{}}
  // a kept draft only holds what still differs from the server (a copy left behind after a send shows nothing)
  const same=(a,b)=>{try{return (a===''||a===null?null:fixed(D(String(a)),6))===(b===null||b===undefined?null:fixed(D(String(b)),6));}catch{return false;}};
  const dr={};for(const [k,cells] of Object.entries(kept?.draft||{})){const row=r.rows?.find(x=>x.key===k);if(!row)continue;
   for(const [cid,val] of Object.entries(cells))if(row.cells[cid]&&!same(val,row.cells[cid].plan?.volume))dr[k]={...(dr[k]||{}),[cid]:val};}
  const nt=Object.fromEntries(Object.entries(kept?.notes||{}).filter(([k,x])=>{const row=r.rows?.find(y=>y.key===k);return row&&(x||'')!==(row.justification||'');}));
  const sd=Object.fromEntries(Object.entries(kept?.season||{}).filter(([k,x])=>{const [child,cid]=k.split('|');const row=r.rows?.find(y=>y.cells[cid]?.node===child);const cur=row?.cells[cid]?.season;
   return cur&&(x===null?cur.custom:!cur.custom||x.map(v=>Number(v).toFixed(2)).join()!==cur.pcts.join());}));
  setDraft(dr);setNotes(nt);setSeasonDrafts(sd);return r;};
 useEffect(()=>{act.run(()=>load(node));},[node,cycleId,cell]);
 const nChanged=Object.values(draft).reduce((n,x)=>n+Object.keys(x).length,0)+Object.keys(notes).length+Object.keys(seasonDrafts).length,dirty=nChanged>0;
 const sentMode=!!(d?.view?.sent&&d.view.editable&&!readOnly);
 useUnsavedChanges(dirty);
 // drafts save themselves 1.5 s after the last change
 useEffect(()=>{if(!dirty||sentMode)return;const h=setTimeout(()=>saveRef.current?.(),1500);return ()=>clearTimeout(h);},[draft,notes]);
 useEffect(()=>{if(!sentMode)return;try{if(dirty)localStorage.setItem(draftKey(d.view.id),JSON.stringify({draft,notes,season:seasonDrafts}));else localStorage.removeItem(draftKey(d.view.id));}catch{}},[draft,notes,seasonDrafts,sentMode]);
 // the months of the draft come from the server (debounced)
 useEffect(()=>{if(!d||d.none||(!dirty&&!seasonDraft)){setTrend(null);return;}const h=setTimeout(()=>{
  const sd=seasonDraft&&seasonDraft.pcts.every(x=>x!==''&&!Number.isNaN(Number(x)))&&Math.abs(seasonDraft.pcts.reduce((a,x)=>a+Math.round(Number(x)*100),0)-10000)<=Math.round(Number(d.cycle.seasonTolerance||0)*100)?[seasonDraft]:[];
  const list=[...seasonList(seasonDrafts).filter(x=>!sd.some(y=>y.child===x.child&&y.cell===x.cell)),...sd];
  api(`cycles/${cycleId}/split/${d.view.id}/preview`,{method:'POST',data:{cells:cellsOf(draft),seasonality:list}}).then(r=>setTrend(r.trend)).catch(()=>{});},400);return ()=>clearTimeout(h);},[draft,seasonDraft,seasonDrafts]);
 if(!d)return <Notice error={act.error}/>;
 if(d.none)return <p>{t('alloc.noScope')}</p>;
 const cy=d.cycle,dp=cy.moneyDecimals??2,vdp=cy.volumeDecimals??2,cur=cy.currency,v=d.view,ed=v.editable&&!readOnly&&!printing;   // D-130: printed read-only
 const fmt=(x,p=dp)=>x===null||x===undefined?'—':num(fixed(dec(x),p),p);
 const fmt0=x=>x===null||x===undefined?'—':num(fixed(dec(x),0),0);
 const pctTxt=x=>x===null||x===undefined?'—':`${cmp(x,0n)>0?'+':''}${num(fixed(x,1),1)}%`;
 const cellName=id=>{const c=d.cells.find(x=>x.id===id);return c?`${company(c.company)} ${c.channel}`:'';};
 const year=n=>Number(cy.year)+n;
 const monthYear=x=>x?`${t('month.'+x.month)} ${x.year}`:'—';   // "Nov 2026"
 // live VOLUME of a row in a cell (D-119): the draft, else the saved plan; its value = volume × the row's ASP 2027
 // (a preview — the server recomputes on save)
 const liveOf=(r,cell)=>{const x=draft[r.key]?.[cell];if(x!==undefined)return x===''?null:dec(x);return dec(r.cells[cell]?.plan?.volume);};
 const valueOf=(r,cell)=>{const x=draft[r.key]?.[cell];if(x===undefined)return dec(r.cells[cell]?.plan?.value);const q=liveOf(r,cell),a=dec(r.cells[cell]?.asp);return q===null||a===null?null:round(mul(q,a),dp);};
 const inputOf=(r,cell)=>{const x=draft[r.key]?.[cell];if(x!==undefined)return x;const p=r.cells[cell]?.plan?.volume;return p===null||p===undefined?'':fixed(D(p),vdp);};
 const edit=(r,cell,val)=>setDraft(x=>({...x,[r.key]:{...(x[r.key]||{}),[cell]:val}}));
 const noteOf=r=>notes[r.key]??r.justification??'';
 // a row's plan in VALUE across its cells (comparisons are in value: vs forecast, vs last year)
 const rowPlan=r=>{const vals=d.cells.filter(c=>r.cells[c.id]).map(c=>valueOf(r,c.id)).filter(x=>x!==null);return vals.length?sum(vals):null;};
 // progress bars follow the typing (engine balance in VOLUME, preview only); `worth` = the value of the split volume
 // a leftover up to the absorb limit is put on the largest row when saved (D-75/D-119), so the preview counts it as split
 const previewTol=(()=>{const a=dec(cy.tolerance?.absorbVolume??'1'),v=dec(cy.tolerance?.volume??'0');return fixed(a>v?a:v,6);})();
 const balanceOf=(b,volOf,valOf)=>balance({assigned:b.assigned===null?null:{value:dec(b.assignedValue),volume:dec(b.assigned)},basis:'VOLUME',volumeTolerance:previewTol,
  children:d.rows.filter(r=>r.cells[b.cell]).map(r=>({value:valOf(r),volume:volOf(r),unit:b.unit}))});
 const bars=d.bars.map(b=>{const x=balanceOf(b,r=>liveOf(r,b.cell),r=>valueOf(r,b.cell));
  return {...b,distributed:x.distributed,remaining:x.remaining,ok:x.ok,worth:x.worth};});
 const blocked=bars.filter(b=>barState(b)!=='ok');
 const whyOf=b=>{const s=barState(b);return s==='none'?t('sv.why.noTarget',{cell:cellName(b.cell)}):t(s==='over'?'sv.why.over':'sv.why.under',{cell:cellName(b.cell),amount:`${fmt(absD(b.remaining),vdp)} ${b.unit}`});};
 // "worth 49.6M LYD of 49.8M given" — the value of the split volume, information only, never blocking (D-119)
 const worthText=b=>b.worth?.distributed===null||b.worth?.distributed===undefined||b.assignedValue===null?'':t('sv.bar.worth',{worth:lydShort(txt(b.worth.distributed)),given:lydShort(txt(b.assignedValue)),cur});
 function cellsOf(dr){
  const out=[];for(const b of d.bars){if(b.locked)continue;const rows=[];
   for(const r of d.rows){if(!r.cells[b.cell])continue;const hasV=dr[r.key]?.[b.cell]!==undefined,hasN=notes[r.key]!==undefined;if(!hasV&&!hasN)continue;
    rows.push({child:r.cells[b.cell].node,volume:hasV?(dr[r.key][b.cell]===''?null:dr[r.key][b.cell]):r.cells[b.cell].plan?.volume??null,justification:noteOf(r)||null});}
   if(rows.length)out.push({cell:b.cell,version:b.version,rows});}
  return out;}
 const save=async()=>{const snapD=draft,snapN=notes;if(!dirty||!ed||saving==='saving')return;setSaving('saving');act.setError('');
  try{await api(`cycles/${cycleId}/split/${v.id}/save`,{method:'POST',data:{cells:cellsOf(snapD)}});
   const r=await api(`cycles/${cycleId}/split/${v.id}`);setD(r);
   setDraft(cur=>cur===snapD?{}:cur);setNotes(cur=>cur===snapN?{}:cur);setSaving('saved');}
  catch(e){setSaving(null);act.setError(e.message);if(e.details?.code==='STALE_SCOPE')await load(v.id);}};
 saveRef.current=save;
 // Submit = my split down to my team (D-102): before the first send the draft is saved first; after it, the draft goes with the send,
 // and the server asks before it overwrites what the next level already has (CONFIRM_OVERWRITE → the question below).
 const send=({confirm=false,acting=false}={})=>act.run(async()=>{
  if(!sentMode&&dirty)await save();
  let r;try{r=await api(`cycles/${cycleId}/split/${v.id}/send`,{method:'POST',data:{...(sentMode?{cells:cellsOf(draft),seasonality:seasonList(seasonDrafts)}:{}),confirm,act:acting}});}
  catch(e){if(e.details?.code==='CONFIRM_OVERWRITE'){setAsk({changes:e.details.changes,segments:e.details.segments||[],acting});return;}if(e.details?.code==='ACT_FOR_MISSING'){setActAsk({nodes:e.details.nodes,confirm});return;}throw e;}
  setAsk(null);setActAsk(null);try{localStorage.removeItem(draftKey(v.id));}catch{}
  await load(v.id);
  const msg=[t(r.kind==='RESEND'?'sv.resent':'sv.sent',{names:r.sentTo.join(rtl?'، ':', ')}),r.acting?.length?t('sv.act.done',{names:r.acting.map(x=>'\u2068'+x.name+'\u2069').join(rtl?'، ':', '),role:roleOf(r.acting[0].type)}):'',
   ...(r.autoApproved||[]).map(x=>t('sv.autoApproved',{role:roleOf(x.approverType)}))].filter(Boolean).join(' ');
  act.setMessage(msg);onSent?.({message:msg,autoApproved:r.autoApproved||[],acting:r.acting||[]});});
 // Fill for me: the server's assist per cell, shown as a preview with the new balance before it is applied
 // MANUAL: clear the numbers and type them yourself (asks first when there are numbers already)
 const manual=async()=>{const any=d.rows.some(r=>d.cells.some(c=>r.cells[c.id]&&liveOf(r,c.id)!==null));
  if(any&&!await confirmDlg({title:t('assist.MANUAL'),message:t('sv.fill.manualConfirm'),confirmLabel:t('assist.MANUAL')}))return;
  const nd={};for(const r of d.rows)for(const c of d.cells)if(r.cells[c.id])nd[r.key]={...(nd[r.key]||{}),[c.id]:''};setDraft(nd);setPreview(null);};
 const runFill=method=>method==='MANUAL'?manual():act.run(async()=>{const per=[];for(const b of d.bars){if(b.assigned===null||b.locked)continue;const r=await api(`cycles/${cycleId}/scopes/${b.node}/assist`,{method:'POST',data:{cell:b.cell,method}});per.push(r);}
  const vals={};for(const r of per)for(const x of r.rows){const row=d.rows.find(y=>y.cells[r.cell]?.node===x.child);if(row)vals[row.key]={...(vals[row.key]||{}),[r.cell]:x.volume};}   // D-119: volumes
  setPreview({method,vals});});
 // SPLIT_FIXES Part 4 (D-137): "Split the rest equally" for one segment — the server spreads what is left / over
 // over every row of the segment (from the figures on screen), shown as a preview first
 const restEqual=b=>act.run(async()=>{const rows=d.rows.filter(r=>r.cells[b.cell]).map(r=>{const q=liveOf(r,b.cell);return {child:r.cells[b.cell].node,volume:q===null?null:txt(q)};});
  const r=await api(`cycles/${cycleId}/scopes/${b.node}/assist`,{method:'POST',data:{cell:b.cell,method:'REST_EQUAL',rows}});
  const vals={};for(const x of r.rows){const row=d.rows.find(y=>y.cells[r.cell]?.node===x.child);if(row)vals[row.key]={[r.cell]:x.volume};}
  setPreview({method:'REST_EQUAL',vals,capped:r.capped||[]});});
 const applyFill=()=>{const nd={...draft};for(const [k,cells] of Object.entries(preview.vals))nd[k]={...(nd[k]||{}),...Object.fromEntries(Object.entries(cells).map(([c,x])=>[c,x===null?'':fixed(D(x),vdp)]))};setDraft(nd);setPreview(null);};
 const exportXlsx=()=>act.run(async()=>{const res=await fetch(apiUrl(`cycles/${cycleId}/scopes/${v.id}/export?lang=${locale}`),{headers:session?.role?{'x-stap-role':session.role}:{}});
  if(!res.ok)throw Error((await res.json().catch(()=>({}))).error||res.statusText);
  const url=URL.createObjectURL(await res.blob()),a=document.createElement('a');a.href=url;a.download=fileName(`STAP-split-${v.name}.xlsx`);a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
 // a row with the seasonality kept on the screen (after a send) shown as if saved
 const withSeasonDraft=r=>{const cells={};for(const [cid,x] of Object.entries(r.cells)){const k=`${x.node}|${cid}`;
   cells[cid]=k in seasonDrafts?{...x,season:{...x.season,pcts:seasonDrafts[k]??x.season.default,custom:seasonDrafts[k]!==null,source:seasonDrafts[k]!==null?'OWN':'PARENT',draft:true}}:x;}
  return {...r,cells};};
 const seasonRow=season&&d.rows.find(r=>r.key===season)&&withSeasonDraft(d.rows.find(r=>r.key===season));
 const saveSeason=(cell,pcts)=>{const r=seasonRow;
  if(sentMode){setSeasonDrafts(x=>({...x,[`${r.cells[cell].node}|${cell}`]:pcts}));setSeasonDraft(null);act.setMessage(t('sv.season.drafted',{name:r.name}));return;}
  return act.run(async()=>{await api(`cycles/${cycleId}/split/${v.id}/seasonality`,{method:'POST',data:{cell,child:r.cells[cell].node,pcts}});
   const keep=season;const x=await api(`cycles/${cycleId}/split/${v.id}`);setD(x);setSeasonDraft(null);setSeason(keep);},t('sv.season.saved',{name:r.name}));};
 const resetSeason=cell=>saveSeason(cell,null);
 const fillSeason=async(cell,method,from)=>{act.setError('');try{return await api(`cycles/${cycleId}/split/${v.id}/season-fill`,{method:'POST',data:{cell,child:seasonRow.cells[cell].node,method,from}});}catch(e){act.setError(e.message);return null;}};
 const open=id=>{if(dirty){act.setError(t('sv.saveFirst'));return;}setNode(id);};
 // D-140: change a plan I approved myself in an acting role — re-opened, it is auto-approved again on the next Submit
 const reopen=async()=>{if(!await confirmDlg({title:t('sv.rb.reopen'),message:t('sv.rb.reopenConfirm',{name:v.name}),confirmLabel:t('sv.rb.reopen')}))return;
  act.run(async()=>{await api(`cycles/${cycleId}/scopes/${v.id}/reopen-acting`,{method:'POST',data:{}});await load(v.id);},t('sv.rb.reopened'));};
 // D-103 / D-89: the role of a level by its type — a manager level is run by a Senior Manager, a team by a Manager
 function roleOf(type){return t(type==='DIRECTOR'?'node.DIRECTOR':type==='MANAGER'?'alloc.role.MANAGER':'alloc.role.TEAM_LEADER');}
 const markOf=r=>{if(!marks)return null;const ms=Object.values(r.cells).map(x=>marks[x.node]).filter(Boolean);return ms.includes('red')?'red':ms.includes('amber')?'amber':ms[0]||null;};
 const nMarked=marks?d.rows.filter(markOf).length:0;
 const rows=d.rows.filter(r=>(!q||r.name.toLowerCase().includes(q.toLowerCase()))&&(!problemsOnly||markOf(r)));
 const multi=d.cells.length>1;
 // SPLIT_CLEANUP Part 1: one table row per person × segment (a person in two segments: two rows next to each other), one plan column
 const lines=rows.flatMap(r=>{const cs=d.cells.filter(c=>r.cells[c.id]);return cs.map((c,i)=>({r,c,key:r.key+'|'+c.id,first:i===0,span:cs.length}));});
 const lineFar=(r,cid)=>{const col=r.cells[cid].columns;return planWarnings({value:valueOf(r,cid),forecast:dec(col.forecast.value),closed:dec(col.closed.value)},d.planWarning).filter(w=>w.code==='ABOVE'||w.code==='BELOW');};
 const markLine=(r,cid)=>marks?marks[r.cells[cid].node]||null:null;
 const anyPlan=d.rows.some(r=>rowPlan(r)!==null),totalPlan=anyPlan?sum(bars.map(b=>b.worth?.distributed??null).filter(x=>x!==null)):null,totalF=dec(d.total.forecast.value);
 const own=d.path.at(-1),hd=splitHeading(d),acting=v.actingAs;   // REVIEWS_CCO Part 3: an acting role never looks like my own
 return <section className={'alloc xl sv'+(acting?' sv-acting':'')} data-editable={ed?'1':'0'} data-role={acting?'acting':'own'} data-rows={hd.rows}>
  <PrintHead plan={cy.name} version={cy.planVersion} segments={d.cells.map(c=>cellName(c.id)).join(' · ')} owner={v.owner||v.name} status={t('scope.'+v.status)} user={session?.user?.name}/>
  <header className="sv-head">
   <h2 className="xl-title">{t(hd.title,{year:cy.year,name:v.name})}</h2>
   <p className="sub"><bdi>{v.mine?session?.user?.name||v.name:v.name}</bdi> · {[...new Set(d.cells.map(c=>c.channel))].join(' · ')}</p>
   {d.roles?.length>1?<label className="sv-roles">{t('sv.role.label')} <select value={d.roles.find(r=>r.id===v.id||v.nodes?.includes(r.id))?.id||''} onChange={e=>e.target.value&&open(e.target.value)}>
    {!d.roles.some(r=>r.id===v.id||v.nodes?.includes(r.id))?<option value="">{t('sv.role.viewing',{name:v.name})}</option>:null}
    {d.roles.map(r=><option key={r.id} value={r.id}>{t(r.kind==='ACTING'?'sv.role.actingState':'sv.role.ownState',{role:roleOf(r.type),name:r.kind==='ACTING'?r.name:(r.segments||[]).map(x=>{const [co,ch]=x.split(' ');return `${company(co)} ${ch}`;}).join(' + ')||r.name,state:t('sv.rstate.'+(r.state||'TO_SPLIT'))})}</option>)}</select></label>:null}
   {d.path.length>1?<nav className="sv-crumbs" aria-label={t('sv.crumbs')}><ol>{d.path.map((p,i)=><li key={p.id}>{i<d.path.length-1?<button type="button" className="link" onClick={()=>open(p.id)}><bdi>{p.name}</bdi></button>:<strong aria-current="page"><bdi>{p.name}</bdi></strong>}{p.acting?<small className="sub"> ({t('sv.actingAs',{role:roleOf(p.type)})})</small>:null}</li>)}</ol></nav>:null}
  </header>
  {acting?<div className="sv-rolebar" role="note"><strong>{t('sv.rb.as',{role:roleOf(acting.type),name:acting.name})}</strong> <span className="sub">({t('sv.rb.noOwner',{role:roleOf(acting.type)})})</span> {t('sv.rb.what')}
   {!readOnly&&['APPROVED','SUBMITTED'].includes(v.status)?<button type="button" className="ghost small" disabled={act.busy} onClick={reopen}>{t('sv.rb.reopen')}</button>:null}
   {acting.own?<button type="button" className="ghost small" onClick={()=>open(acting.own.id)}>{t('sv.rb.back',{role:roleOf(acting.own.type)})}</button>:null}</div>:null}
  {hd.nothing?<div className="notice sv-nothing" role="status">{acting?t('sv.nothing.team'):t('sv.nothing')}</div>:null}
  {!v.mine?<div className="notice" role="status">{v.owner?t('sv.readOnly',{name:v.owner}):t('sv.readOnlyNobody')} · {t('sv.state.'+(v.sent?'SENT':d.rows.length&&d.bars.every(b=>b.status==='NOT_STARTED')?'NOT_OPENED':'WORKING'))}</div>:null}
  {d.banner&&!readOnly?<div className="notice warn sv-banner" role="alert"><strong>{t('sv.banner.title',{by:d.banner.by||'',date:date(d.banner.at)})}</strong>
   <ul>{d.banner.changes.map((c,i)=><li key={i}>{c.valueChanged?t('sv.banner.value',{cell:`${company(c.company)} ${c.channel}`,old:fmt(c.old,vdp),new:fmt(c.new,vdp),cur:c.unit||''})+(c.newValue!=null?` (${lydShort(c.newValue)} ${cur})`:''):null}{c.valueChanged&&c.season?' · ':''}{c.season?t('sv.banner.season',{cell:`${company(c.company)} ${c.channel}`}):null}</li>)}</ul>
   <span>{t('sv.banner.todo')}</span></div>:null}
  <Notice error={act.error} message={act.message}/>{confirmUi}
  {d.prognosis?.stale?<div className="notice warn" role="status">⚠ {d.prognosis.reason==='NO_SOURCE'?t('sv.prog.noSourceThrough',{date:d.prognosis.source?.through?date(d.prognosis.source.through):'—'}):t('sv.prog.stale',{what:t(d.prognosis.usedActuals?'sv.prog.actuals':'sv.prog.older'),date:d.prognosis.inForceAt?date(d.prognosis.inForceAt):'—'})}</div>
   :d.prognosis?.source?.kind==='UPLOAD'?<p className="sub sv-prog-source" role="status">{t('sv.prog.fromUpload',{date:date(d.prognosis.source.at),from:monthYear(d.prognosis.source.from),to:monthYear(d.prognosis.source.to)})}</p>:null}
  {actAsk?<div className="panel sv-ask" role="alertdialog" aria-labelledby="sv-act-title"><div className="panel-head"><h3 id="sv-act-title">{t('sv.act.title',{role:roleOf(actAsk.nodes[0].type)})}</h3></div><div className="panel-body">
   <p>{t('sv.act.lead',{names:actAsk.nodes.map(n=>'\u2068'+n.name+'\u2069').join(t('sv.and')),role:roleOf(actAsk.nodes[0].type)})}</p>
   <div className="actions"><button className="primary" disabled={act.busy} onClick={()=>send({confirm:actAsk.confirm,acting:true})}>{t('sv.act.yes',{role:roleOf(actAsk.nodes[0].type)})}</button><button className="ghost" disabled={act.busy} onClick={()=>setActAsk(null)}>{t('common.cancel')}</button></div>
  </div></div>:null}
  {ask?<div className="panel sv-ask" role="alertdialog" aria-labelledby="sv-ask-title"><div className="panel-head"><h3 id="sv-ask-title">{t('sv.ask.title')}</h3></div><div className="panel-body">
   <p>{t('sv.ask.lead')}</p>
   <ul>{ask.changes.map((c,i)=><li key={i}><bdi>{c.name}</bdi>: {c.valueChanged?t('sv.ask.value',{old:`${fmt(c.old,vdp)} ${c.unit||''}`,new:`${fmt(c.new,vdp)} ${c.unit||''} · ${lydShort(c.newValue)} ${cur}`,cell:`${company(c.company)} ${c.channel}`}):''}{c.valueChanged&&c.season?' · ':''}{c.season?t('sv.ask.season',{cell:`${company(c.company)} ${c.channel}`}):''} <small className="sub">({t('sv.state.'+c.state)})</small></li>)}</ul>
   {ask.segments?.length?ask.segments.map(x=><p key={x.cell} className="sv-ask-warn" role="alert">⚠ {t('seg.warn.upAsk',{cell:`${company(x.company)} ${x.channel}`,stage:t('seg.stage.'+x.status)})}</p>):null}
   {ask.changes.some(c=>['WORKING','SENT','SUBMITTED'].includes(c.state))?<p className="sv-ask-warn">⚠ {t('sv.ask.started',{names:[...new Set(ask.changes.filter(c=>['WORKING','SENT','SUBMITTED'].includes(c.state)).map(c=>c.name))].join(rtl?'، ':', ')})}</p>:null}
   <p>{t('sv.ask.question')}</p>
   <div className="actions"><button className="primary" disabled={act.busy} onClick={()=>send({confirm:true,acting:ask.acting})}>{t('sv.ask.yes')}</button><button className="ghost" disabled={act.busy} onClick={()=>setAsk(null)}>{t('common.cancel')}</button></div>
  </div></div>:null}

  <div className="sv-barline">
   <div className="split-bars" role="status" aria-live="polite" aria-label={t('split.bars')}>{bars.map(b=>{const st=barState(b),mark=st==='ok'?'✓':st==='none'?'•':'⚠';
    const pc=b.assigned&&dec(b.assigned)!==0n?Math.min(100,Number(fixed(mul(div(b.distributed??0n,dec(b.assigned)),D('100')),1))):0;
    return <div key={b.cell} className={'split-bar sb-'+st}><span className="sb-text"><span aria-hidden="true">{mark}</span> {st==='none'?t('sv.bar.none',{cell:cellName(b.cell)}):acting&&st!=='over'?t('sv.bar.acting',{name:acting.name,total:fmt(b.assigned,0),split:fmt(b.distributed,0),left:fmt(absD(b.remaining),vdp),unit:b.unit,role:roleOf(acting.own?.type||'MANAGER')}):t(st==='over'?'sv.bar.over':'sv.bar',{cell:cellName(b.cell),total:fmt(b.assigned,0),split:fmt(b.distributed,0),left:fmt(absD(b.remaining),vdp),unit:b.unit})}
     {st==='ok'&&b.remaining!==null&&b.remaining!==undefined&&dec(b.remaining)!==0n?<small className="sb-round"> · {t('sv.bar.rounding',{amount:fmt(absD(dec(b.remaining)),vdp)})}</small>:null}
     {st!=='none'&&worthText(b)?<small className="sb-worth"> · {worthText(b)}</small>:null}</span>
     {ed&&!b.locked&&st!=='none'?<button type="button" className="ghost small sb-rest" disabled={st==='ok'||act.busy} title={st==='ok'?t('sv.rest.balanced'):t('sv.rest.hint')} onClick={()=>restEqual(b)}>{t('sv.rest')}</button>:null}
     <span className="sb-progress" aria-hidden="true"><span style={{width:pc+'%'}}/></span></div>;})}</div>
   <div className="sv-tools">
    {ed?<Menu label={t('sv.fill')}>{AUTOFILL.map(m=><button key={m} data-close className="menu-item" disabled={act.busy} onClick={()=>runFill(m)}><strong>{t('assist.'+m)}</strong><small>{t('autofill.'+m,{y:year(-1)})}</small></button>)}</Menu>:null}
    {marks?<label className={'rv-filter'+(problemsOnly?' on':'')}><input type="checkbox" checked={problemsOnly} onChange={e=>setProblemsOnly(e.target.checked)}/> {t('split.filter.problems')} ({nMarked})</label>:null}
    <input type="search" className="search" aria-label={t('sv.find')} placeholder={t('sv.find')} value={q} onChange={e=>setQ(e.target.value)}/>
    {ed?<span className="xl-save" role="status">{saving==='saving'?t('sv.saving'):dirty?t(sentMode?'sv.unsent':'sv.unsaved',{n:nChanged}):sentMode?'✓ '+t('sv.sentState'):'✓ '+t('sv.saved')}</span>:<span className="xl-save">🔒 {t('split.state.locked')}</span>}
    <button className="ghost small" disabled={act.busy} onClick={exportXlsx}>{t('sv.export')}</button>
    <button className="ghost small" disabled={act.busy} onClick={()=>printPage(printName({year:cy.year,segment:d.cells.map(c=>`${c.company}-${c.channel}`).join('+'),owner:v.owner||v.name}),{before:()=>setPrinting(true),after:()=>setPrinting(false)})}>{t('sv.print')}</button>
   </div>
  </div>

  {preview?<div className="panel autofill-preview"><div className="panel-head"><h3>{preview.method==='REST_EQUAL'?t('sv.rest'):t('sv.fill.title',{name:t('assist.'+preview.method)})}</h3></div><div className="panel-body">
   <p className="sub">{t('assist.preview')}</p>
   {preview.capped?.length?<p className="notice warn">{t('sv.rest.capped',{names:preview.capped.map(x=>'⁨'+x.name+'⁩').join(rtl?'، ':', ')})}</p>:null}
   {d.bars.map(b=>{const pv=r=>preview.vals[r.key]?.[b.cell]!==undefined?dec(preview.vals[r.key][b.cell]):liveOf(r,b.cell),pa=r=>{const q=pv(r),a=dec(r.cells[b.cell]?.asp);return q===null||a===null?null:round(mul(q,a),dp);};
    const x=balanceOf(b,pv,pa),st=barState({...b,...x}),wt=worthText({...b,worth:x.worth});
    return <p key={b.cell} className={'split-bar sb-'+st+' sb-static'}><strong>{t('sv.fill.after')}</strong> {st==='none'?t('sv.bar.none',{cell:cellName(b.cell)}):t(st==='over'?'sv.bar.over':'sv.bar',{cell:cellName(b.cell),total:fmt(b.assigned,0),split:fmt(x.distributed,0),left:fmt(absD(x.remaining),vdp),unit:b.unit})}{wt?` · ${wt}`:''}</p>;})}
   <table className="mini"><thead><tr><th>{t('sv.col.name')}</th><th className="n">{t('sv.col.plan',{y:year(0)})}</th></tr></thead>
    <tbody>{d.rows.flatMap(r=>d.cells.filter(c=>r.cells[c.id]).map(c=><tr key={r.key+'|'+c.id}><td><bdi>{r.name}</bdi> <span className="sv-tag">{cellName(c.id)}</span></td><td className="n"><s className="sub">{fmt(liveOf(r,c.id),vdp)}</s> <strong>{fmt(preview.vals[r.key]?.[c.id]??null,vdp)}</strong> {c.unit}</td></tr>))}</tbody></table>
   <div className="actions"><button className="primary" onClick={applyFill}>{t('sv.fill.apply')}</button><button className="ghost" onClick={()=>setPreview(null)}>{t('common.cancel')}</button></div>
  </div></div>:null}

  {hd.nothing?null:<div className="xl-wrap"><table className="xl-grid sv-grid sv-one" aria-label={t('sv.grid')}>
   <thead><tr>
    <th scope="col" className="xl-person">{t('sv.col.name')}</th>
    {HIST.map(([k,dy])=><th key={k} scope="col" className="n">{k==='closed'?t('sv.col.closedY',{y:year(dy)}):k==='forecast'?t('sv.col.prognosis',{y:year(dy)}):year(dy)}
     {k==='closed'?<small>{t('col.closedProjected',{y1:year(-3),y2:year(-2)})}</small>:<small>{t('sv.col.histSub')}</small>}</th>)}
    <th scope="col" className="n xl-h-edit">{t('sv.col.plan',{y:year(0)})}<small>{t('sv.col.worthSub',{cur})}</small></th>
    <th scope="col" className="n">{t('sv.col.vsF')}<small>{t('sv.col.vsFSub')}</small></th><th scope="col" className="xl-reason">{t('sv.col.reason')}</th><th scope="col">{t('sv.col.season')}</th>
   </tr></thead>
   <tbody>{lines.map(({r,c,key,first,span})=>{const x=r.cells[c.id],col=x.columns,far=lineFar(r,c.id),live=liveOf(r,c.id),val=valueOf(r,c.id),vf=variance(val,dec(col.forecast.value)).pct,mk=markLine(r,c.id);
    const notSplit=!ed&&live===null,ce=ed&&!d.bars.find(b=>b.cell===c.id)?.locked;   // a finalised segment stays read-only (D-112)
    return <tr key={key} className={'xl-row'+(far.length?' far':'')+(mk?' mark-'+mk:'')+(first?'':' sv-cont')} data-cell={c.id}>
     <th scope="row" className="xl-person"><div className="name-text">{mk?<span className={'rv-dot rv-'+mk} role="img" aria-label={t('split.mark.'+mk)} title={t('split.mark.'+mk)}/>:null}{r.drill?<button type="button" className="link" onClick={()=>open(r.drill)}><bdi>{r.name}</bdi> ›</button>:<bdi>{r.name}</bdi>}
      {' '}<span className="sv-tag" data-cell={c.id}>{cellName(c.id)}</span>
      {first&&r.memberId&&(r.start||r.probationEnd)?<small className="row-start">{r.start?t('sv.start',{date:date(r.start)}):null}{r.probationEnd&&r.probationEnd>=`${cy.year}-01-01`?<>{r.start?' · ':''}{t('sv.probation',{date:date(r.probationEnd)})}</>:null}{r.planned?<> · {t('sv.plannedHire')}</>:null}</small>:null}
      <small className="row-status">{first&&r.ownerless&&!r.acting?(r.owner?.name?t('team.group.acting',{name:r.owner.name}):t('sv.ownerless'))+' · ':''}{first&&r.acting?t('sv.actingBy',{name:r.acting.name||''})+' · ':''}{t('sv.state.'+(x.state||r.state))}</small></div></th>
     {HIST.map(([k])=><td key={k} className="n hc"><Hist x={col[k]} unit={c.unit}/>{k==='forecast'&&first&&r.memberId&&col.forecast.value!==null?<button type="button" className="link small hc-why" onClick={()=>setExplain(r.memberId)}>{t('alloc.why')}</button>:null}</td>)}
     {/* the input is the VOLUME; under it, read-only: the unit, its value worth (volume × the row's ASP, the server recomputes) and the ASP */}
     <td className={ce?'xl-edit sv-vol':'xl-lock n sv-typed sv-vol'}>{ce?<NumberInput value={inputOf(r,c.id)} dp={vdp} label={`${t('sv.col.targetVol',{y:year(0),unit:c.unit})} · ${cellName(c.id)} · ${r.name}`} onNegative={()=>act.setError(t('sv.negative'))} onChange={val=>edit(r,c.id,val)}/>
      :notSplit?<small className="sub">{t('sv.notSplit')}</small>:<span title={live===null?undefined:`${fmt(live,vdp)} ${c.unit}`}>{fmt0(live)}</span>}
      <small className="sv-worth" title={t('sv.aspLocked')}>{c.unit} · {t('sv.worthLine',{worth:val===null?'—':fmt0(val),cur,asp:fmt(x.asp,2)})} 🔒</small></td>
     <td className={'n xl-calc'+(far.length?' xl-amber':'')}>{pctTxt(vf)}{far.length?<span className="flag-icon" tabIndex={0} role="img" aria-label={t('sv.far',{pct:pctTxt(vf)})} data-tip={t('sv.far',{pct:pctTxt(vf)})}> ⚠</span>:null}</td>
     {first?(ed?<td rowSpan={span} className="xl-edit xl-reason"><input className="xl-in xl-text" value={noteOf(r)} aria-label={`${t('sv.col.reason')} · ${r.name}`} onChange={e=>setNotes(n=>({...n,[r.key]:e.target.value}))}/></td>
      :<td rowSpan={span} className="xl-lock xl-reason">{noteOf(r)?<bdi>{noteOf(r)}</bdi>:''}</td>):null}
     <td><button type="button" className={'small ghost sv-season-btn'+(season===r.key&&seasonCell===c.id?' on':'')} aria-pressed={season===r.key&&seasonCell===c.id} onClick={()=>{setSeasonDraft(null);const on=season===r.key&&seasonCell===c.id;setSeason(on?null:r.key);setSeasonCell(on?null:c.id);}}>
      {t('sv.col.season')}{withSeasonDraft(r).cells[c.id]?.season?.custom?<span className="sv-custom"> · {t('sv.season.custom')}</span>:null}</button></td>
    </tr>;})}
    {!lines.length?<tr><td colSpan={9} className="sub">{t('split.noRows')}</td></tr>:null}</tbody>
   {/* one subtotal per segment (its own unit), then the Total in value only: volumes of different units are never added (rule 5) */}
   <tfoot>{bars.map(b=>{const ct=d.cellTotals?.[b.cell]||{},w=anyPlan?b.worth?.distributed??null:null;
    return <tr key={b.cell} className="xl-total sv-subtotal" data-cell={b.cell}>
     <th scope="row" className="xl-person">{t('sv.subtotal',{cell:cellName(b.cell)})}</th>
     {HIST.map(([k])=><td key={k} className="n hc"><Hist x={ct[k]} unit={b.unit}/></td>)}
     <td className="n sv-vol">{anyPlan?<span title={`${fmt(b.distributed,vdp)} ${b.unit}`}>{fmt0(b.distributed)} {b.unit}</span>:'—'}
      {w!=null?<small className="sv-worth">{t('sv.worthLine',{worth:fmt0(w),cur,asp:b.distributed&&dec(b.distributed)>0n?fmt(div(dec(w),dec(b.distributed)),2):'—'})}</small>:null}</td>
     <td className="n">{pctTxt(variance(w===null?null:dec(w),dec(ct.forecast?.value)).pct)}</td><td/><td/></tr>;})}
    {multi?<tr className="xl-total sv-grandtotal">
     <th scope="row" className="xl-person">{t('sv.totalValue',{n:d.rows.length,cur})}</th>
     {HIST.map(([k])=><td key={k} className="n hc"><Hist x={{value:d.total[k]?.value??null}} unit={cur} valueOnly/></td>)}
     <td className="n"><strong>{fmt0(totalPlan)}</strong> <small>{cur}</small></td>
     <td className="n">{pctTxt(variance(totalPlan,totalF).pct)}</td><td/><td/></tr>:null}
   </tfoot>
  </table></div>}

  {seasonRow?<SeasonPanel key={seasonRow.key+'|'+seasonCell} start={seasonCell} row={seasonRow} cells={d.cells} cellName={cellName} months={d.months} tolerance={cy.seasonTolerance} editable={ed} busy={act.busy}
   onSave={saveSeason} onReset={resetSeason} onFill={fillSeason} others={cid=>d.rows.filter(r=>r.key!==seasonRow.key&&r.cells[cid]).map(r=>({node:r.cells[cid].node,name:r.name}))} year={Number(cy.year)} onClose={()=>{setSeason(null);setSeasonCell(null);setSeasonDraft(null);}} onDraft={(cell,pcts)=>{if(ed)setSeasonDraft({child:seasonRow.cells[cell].node,cell,pcts});}}/>:null}
  {/* D-130: each row's seasonality as a compact 12-month table, on paper only */}
  <section className="print-only print-season"><h3>{t('sv.col.season')}</h3><table><thead><tr><th>{t('sv.col.name')}</th>{d.months.map(m=><th key={m}>{t('month.'+m)}</th>)}</tr></thead>
   <tbody>{d.rows.flatMap(r=>Object.entries(r.cells).map(([cid,x])=><tr key={r.key+cid}><td><bdi>{r.name}</bdi>{d.cells.length>1?` · ${cellName(cid)}`:''}</td>{d.months.map(m=><td key={m}>{num(x.season?.pcts?.[m-1],2)}</td>)}</tr>))}</tbody></table></section>
  <MonthlyTrend trend={trend||d.trend} history={d.history} cells={d.cells} months={d.months} cur={cur} cellName={cellName} year={cy.year}/>

  {ed?<div className="alloc-actions sv-bottom">
   <button className="ghost" disabled={!dirty||act.busy} onClick={()=>{setDraft({});setNotes({});setSeasonDrafts({});setAsk(null);}}>{t('sv.cancel')}</button>
   <span className="grow">{blocked.length?<small className="send-why">{blocked.map(whyOf).join(' · ')}</small>:null}</span>
   <button className="primary" disabled={!!blocked.length||act.busy||saving==='saving'||(sentMode&&!dirty)} title={sentMode&&!dirty?t('sv.nothingNew'):undefined} onClick={()=>send()}>{t('sv.send')}</button>
  </div>:null}
  {explain?<Explain api={api} cycleId={cycleId} member={explain} onClose={()=>setExplain(null)}/>:null}
 </section>;
}
