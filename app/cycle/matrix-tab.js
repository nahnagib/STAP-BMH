'use client';
// The canonical company × channel matrix (§14). The Admin types each cell's Value and reference ASP (Volume is
// derived by the server); company, channel and group totals are sums of the cells, never typed into the cells.
// Suggested defaults (task 3): Value = Closed × (1 + growth %), ASP = Closed ASP, from the server. They pre-fill an
// empty matrix and can be restored or cleared; nothing is official until the Admin saves (the save is audited with
// which cells kept the suggestion).
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,Num,useAction,ConfirmButton} from './common.js';
import {decimalInput} from '../../lib/format.mjs';

// Server decimals arrive with 6 places; inputs show them without trailing zeros (60000000.000000 → 60000000).
// D-93: the old pattern (/.?0+$/) dropped the digit before the zeros (14890956.250000 → 14890956.2)
const trim=decimalInput;
const same=(a,b)=>{const x=String(a??'').trim(),y=String(b??'').trim();return x===y||(x!==''&&y!==''&&Number(x)===Number(y));};
export default function MatrixTab({api,data,session,onChange}){
 const {t,company,num}=useT(),act=useAction(),c=data.cycle;
 const [m,setM]=useState(null),[edit,setEdit]=useState({}),[ind,setInd]=useState({}),[sug,setSug]=useState(null),[growth,setGrowth]=useState(c.config.referenceGrowthPct??'10');
 const editable=session.role==='Admin'&&!!c.basicsEditable;   // also after launch while nothing is submitted (D-82)
 const sugOf=s=>Object.fromEntries(s.cells.map(x=>[x.cell,{value:trim(x.value),asp:trim(x.asp)}]));
 const load=()=>act.run(async()=>{const r=await api(`cycles/${c.id}/matrix`);setM(r);
  let e=Object.fromEntries(r.cells.map(x=>[x.id,{value:trim(x.value),asp:trim(x.asp)}]));
  if(editable){const s=await api(`cycles/${c.id}/suggestions?growth=${encodeURIComponent(growth)}`);setSug(s);if(s.available&&r.cells.every(x=>x.value===null))e=sugOf(s);}
  setEdit(e);
  setInd({GROUP:trim(r.independent.GROUP),...Object.fromEntries(Object.entries(r.independent.COMPANY||{}).map(([k,v])=>['COMPANY:'+k,trim(v)])),...Object.fromEntries(Object.entries(r.independent.CHANNEL||{}).map(([k,v])=>['CHANNEL:'+k,trim(v)]))});});
 useEffect(()=>{load();},[c.id,c.version]);
 const indPayload=()=>{const independent={GROUP:ind.GROUP||null,COMPANY:{},CHANNEL:{}};
  for(const [k,v] of Object.entries(ind))if(k.includes(':')&&v!==''){const [kind,key]=k.split(':');independent[kind][key]=v;}return independent;};
 const cellPayload=()=>(m?.cells||[]).filter(x=>(edit[x.id]?.value??'')!=='').map(x=>({cell:x.id,value:edit[x.id].value,asp:edit[x.id].asp||null}));
 // D-93: live totals while typing — the server computes them (Volume, weighted totals, reconciliation); nothing is saved
 const [pv,setPv]=useState(null);
 useEffect(()=>{if(!editable||!m)return;const id=setTimeout(()=>{api(`cycles/${c.id}/references/preview`,{method:'POST',data:{cells:cellPayload(),independent:indPayload()}}).then(setPv,()=>setPv(null));},350);return ()=>clearTimeout(id);},[edit,ind,m]);
 if(!m)return act.error?<Notice error={act.error}/>:<div className="notice" role="status">{t('common.loading')}</div>;
 const applyGrowth=()=>act.run(async()=>{const s=await api(`cycles/${c.id}/suggestions?growth=${encodeURIComponent(growth)}`);setSug(s);setEdit(sugOf(s));});
 const save=()=>act.run(async()=>{
  const r=await api(`cycles/${c.id}/references`,{method:'POST',data:{version:c.version,independent:indPayload(),suggestion:sug?.available?{growthPct:sug.growthPct}:null,cells:cellPayload()}});
  setM(r);onChange();},t('common.saved'));
 const cell=(co,ch)=>m.cells.find(x=>x.company===co&&x.channel===ch);
 const sc=id=>sug?.cells.find(x=>x.cell===id);
 const unsaved=editable&&m.cells.some(x=>!same(edit[x.id]?.value,x.value)||!same(edit[x.id]?.asp,x.asp));
 const v=editable&&pv?pv:m,live=id=>v.cells.find(x=>x.id===id)||{};   // what the totals show: the server's preview of the typed values
 const total=a=><><Num v={a.value} cycle={c.config}/>{a.mixedUnits?<small className="sub"> · {t('matrix.mixedUnits')}</small>:a.volume?<small className="sub"> · <Num v={a.volume} kind="volume" cycle={c.config}/> @ <Num v={a.asp} cycle={c.config}/></small>:null}</>;
 const indInput=key=>editable?<input className="small-input" aria-label={t('matrix.independent')+' '+key} inputMode="decimal" value={ind[key]??''} onChange={e=>setInd({...ind,[key]:e.target.value})}/>:ind[key]?<Num v={ind[key]} cycle={c.config}/>:null;
 const Y=c.planningYear-1;
 return <section className="panel"><div className="panel-head"><h2>{t('tab.matrix')}</h2>{v.ok?<span className="chip chip-good">{t('matrix.reconciled')}</span>:<span className="chip chip-bad">{t('matrix.notReconciled')}</span>}
  {unsaved?<span className="chip chip-warn">{t('matrix.unsaved')}</span>:null}{unsaved&&pv?<span className="chip chip-info">{t('wiz.liveTotals')}</span>:null}</div>
  <div className="panel-body"><Notice error={act.error} message={act.message}/>
  {editable&&sug?<div className="suggest-bar">
   {sug.available?<><p className="sub">{t('sug.basis',{year:Y})}</p>
    <div className="inline-form"><label htmlFor="sug-g">{t('sug.growth')}</label><input id="sug-g" className="small-input" inputMode="decimal" value={growth} onChange={e=>setGrowth(e.target.value)}/>
     <button type="button" disabled={act.busy} onClick={applyGrowth}>{t('sug.reset')}</button>
     <button type="button" className="ghost" disabled={act.busy} onClick={()=>setEdit(Object.fromEntries(m.cells.map(x=>[x.id,{value:'',asp:''}])))}>{t('sug.clear')}</button>
     <span className="sub">{t('sug.matrixPreview',{v:num(sug.matrix.group,c.config.moneyDecimals),ok:sug.matrix.ok?t('common.yes'):t('common.no')})}</span></div></>
   :<div className="notice">{t('sug.beginFirst')}</div>}
   {unsaved?<div className="notice warning" role="status">{t('sug.notSaved')}</div>:null}
  </div>:null}
  <div className="table-wrap"><table className="matrix"><thead><tr><th>{t('matrix.company')}</th>{['B2B','B2C'].map(ch=><th key={ch}>{t('channel.'+ch)}</th>)}<th>{t('matrix.total')}</th><th>{t('matrix.independent')}</th></tr></thead>
   <tbody>{Object.keys(m.byCompany).map(co=><tr key={co}><th scope="row">{company(co)}</th>
    {['B2B','B2C'].map(ch=>{const x=cell(co,ch);if(!x)return <td key={ch}>—</td>;const s=sc(x.id),isSug=s&&s.value&&same(edit[x.id]?.value,s.value)&&same(edit[x.id]?.asp,s.asp);
     return <td key={ch}>{editable?<div className="cell-edit">{isSug?<span className="chip chip-info">{t('sug.suggested')}</span>:null}
      <label>{t('matrix.value')}<input inputMode="decimal" value={edit[x.id]?.value??''} onChange={e=>setEdit({...edit,[x.id]:{...edit[x.id],value:e.target.value}})}/></label>
      <label>{t('matrix.asp')}<input inputMode="decimal" value={edit[x.id]?.asp??''} onChange={e=>setEdit({...edit,[x.id]:{...edit[x.id],asp:e.target.value}})}/></label></div>:<Num v={x.value} cycle={c.config}/>}
      <small className="sub">{t('matrix.volume')}: <Num v={live(x.id).volume??null} kind="volume" cycle={c.config}/> {x.unit}</small>
      {live(x.id).error?<small className="chip chip-bad" title={live(x.id).error}>{t('wiz.cellInvalid')}</small>:null}
      {s?<small className="sub">{s.closed.value!==null?<>{t('sug.closed',{year:Y})}: <Num v={s.closed.value} cycle={c.config}/> @ <Num v={s.closed.asp} cycle={c.config}/></>:t('sug.noClosed',{year:Y})}</small>:null}</td>;})}
    <td>{total(v.byCompany[co])}</td><td>{indInput('COMPANY:'+co)}</td></tr>)}</tbody>
   <tfoot><tr><th scope="row">{t('matrix.channelTotal')}</th>{['B2B','B2C'].map(ch=><td key={ch}>{v.byChannel[ch]?total(v.byChannel[ch]):'—'}<div>{indInput('CHANNEL:'+ch)}</div></td>)}<td><strong>{total(v.group)}</strong></td><td>{t('group')} {indInput('GROUP')}</td></tr></tfoot>
  </table></div>
  {v.checks.filter(x=>!x.ok).length?<ul className="checks">{v.checks.filter(x=>!x.ok).map((x,i)=><li key={i} className="bad"><code>{x.code}</code> {x.key||''} {x.diff?<>Δ <Num v={x.diff} cycle={c.config}/></>:null}{x.message||''}</li>)}</ul>:null}
  {editable?<ConfirmButton label={t('common.save')} confirm={t('matrix.saveConfirm',{year:c.planningYear})} disabled={act.busy} onConfirm={save}/>:null}
 </div></section>;
}
