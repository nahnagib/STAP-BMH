'use client';
// Reference targets & ASP (§14, VOLUME_PLAN Part 2b): the Admin types exactly 8 numbers — Value and ASP of Majaal B2B,
// Tika B2B, Majaal B2C and Tika B2C. Volume = Value ÷ ASP and every total (company rows, channel columns, group) are
// computed by the server and read-only, so they cannot disagree. Company totals show a volume (one unit per company);
// across companies only value (units differ, CLAUDE.md rule 5). "Use prognosis" fills each cell with its Prognosis
// 2027 and ASP 2027 (so Volume = Σ prognosis volume); nothing is official until the Admin saves (audited).
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,Num,useAction,ConfirmButton,ProgTag} from './common.js';
import {decimalInput} from '../../lib/format.mjs';

const trim=decimalInput;   // server decimals arrive with 6 places; inputs show them without trailing zeros
const same=(a,b)=>{const x=String(a??'').trim(),y=String(b??'').trim();return x===y||(x!==''&&y!==''&&Number(x)===Number(y));};
const COMPANIES=['MAJAAL','TIKA'],CHANNELS=['B2B','B2C'];
export default function MatrixTab({api,data,session,onChange}){
 const {t,company}=useT(),act=useAction(),c=data.cycle;
 const [m,setM]=useState(null),[edit,setEdit]=useState({}),[sug,setSug]=useState(null),[pv,setPv]=useState(null);
 const editable=session.role==='Admin'&&!!c.basicsEditable;   // also after launch while nothing is submitted (D-82)
 const sugOf=s=>Object.fromEntries(s.cells.map(x=>[x.cell,{value:trim(x.value),asp:trim(x.asp)}]));
 const load=()=>act.run(async()=>{const r=await api(`cycles/${c.id}/matrix`);setM(r);
  setEdit(Object.fromEntries(r.cells.map(x=>[x.id,{value:trim(x.value),asp:trim(x.asp)}])));
  if(editable)setSug(await api(`cycles/${c.id}/suggestions`));});
 useEffect(()=>{load();},[c.id,c.version]);
 const cellPayload=()=>(m?.cells||[]).filter(x=>(edit[x.id]?.value??'')!=='').map(x=>({cell:x.id,value:edit[x.id].value,asp:edit[x.id].asp||null}));
 // live totals while typing — the server computes them (Volume, weighted totals); nothing is saved
 useEffect(()=>{if(!editable||!m)return;const id=setTimeout(()=>{api(`cycles/${c.id}/references/preview`,{method:'POST',data:{cells:cellPayload()}}).then(setPv,()=>setPv(null));},350);return ()=>clearTimeout(id);},[edit,m]);
 if(!m)return act.error?<Notice error={act.error}/>:<div className="notice" role="status">{t('common.loading')}</div>;
 const save=()=>act.run(async()=>{
  const r=await api(`cycles/${c.id}/references`,{method:'POST',data:{version:c.version,suggestion:sug?.available?{source:'PROGNOSIS'}:null,cells:cellPayload()}});
  setM(r);onChange();},t('common.saved'));
 const cellOf=(co,ch)=>m.cells.find(x=>x.company===co&&x.channel===ch);
 const sc=id=>sug?.cells.find(x=>x.cell===id);
 const unsaved=editable&&m.cells.some(x=>!same(edit[x.id]?.value,x.value)||!same(edit[x.id]?.asp,x.asp));
 const v=editable&&pv?pv:m,live=id=>v.cells.find(x=>x.id===id)||{};
 const missing=m.cells.reduce((n,x)=>n+((edit[x.id]?.value??'')===''?1:0)+((edit[x.id]?.asp??'')===''?1:0),0);
 const Y=c.planningYear;
 const ref=(label,x,unit)=>x&&x.value!==null?<small className="mx-ref">{label}: <Num v={x.value} cycle={c.config}/> · <Num v={x.volume} kind="volume" cycle={c.config}/> {unit} @ <Num v={x.asp} cycle={c.config}/></small>:<small className="mx-ref">{label}: {t('common.na')}</small>;
 const valueTotal=a=>a?<Num v={a.value} cycle={c.config}/>:'—';
 return <section className="panel mx"><div className="panel-head"><h2>{t('tab.matrix')}</h2>
  {missing?<span className="chip chip-warn">{t('mx.missing',{n:missing})}</span>:<span className="chip chip-good">{t('mx.complete')}</span>}
  {unsaved?<span className="chip chip-warn">{t('matrix.unsaved')}</span>:null}</div>
  <div className="panel-body"><Notice error={act.error} message={act.message}/>
  <p className="sub">{t('mx.lead')}</p>
  {editable?<div className="actions mx-tools">
   <button type="button" disabled={act.busy||!sug?.available} title={sug&&!sug.available?t('mx.noPrognosis'):undefined} onClick={()=>setEdit(sugOf(sug))}>{t('mx.usePrognosis')}</button>
   <button type="button" className="ghost" disabled={act.busy} onClick={()=>setEdit(Object.fromEntries(m.cells.map(x=>[x.id,{value:'',asp:''}])))}>{t('sug.clear')}</button>
   {sug&&!sug.available?<small className="sub">{t(sug.reason==='BEGIN_SETUP_FIRST'?'sug.beginFirst':'mx.noPrognosis')}</small>:null}
   {unsaved?<small className="sub">{t('sug.notSaved')}</small>:null}</div>:null}
  <div className="table-wrap"><table className="matrix mx-grid"><thead><tr><th scope="col">{t('matrix.company')}</th>{CHANNELS.map(ch=><th key={ch} scope="col">{t('channel.'+ch)}</th>)}<th scope="col">{t('mx.companyTotal')}</th></tr></thead>
   <tbody>{COMPANIES.map(co=><tr key={co}><th scope="row">{company(co)}</th>
    {CHANNELS.map(ch=>{const x=cellOf(co,ch);if(!x)return <td key={ch}>—</td>;const s=sc(x.id),isSug=s&&s.value&&same(edit[x.id]?.value,s.value)&&same(edit[x.id]?.asp,s.asp);
     return <td key={ch} className="mx-cell">
      {editable?<div className="cell-edit">
       <label>{t('matrix.value')} ({c.config.currency})<input inputMode="decimal" className="mx-in" value={edit[x.id]?.value??''} onChange={e=>setEdit({...edit,[x.id]:{...edit[x.id],value:e.target.value}})}/></label>
       <label>{t('matrix.asp')}<input inputMode="decimal" className="mx-in" value={edit[x.id]?.asp??''} onChange={e=>setEdit({...edit,[x.id]:{...edit[x.id],asp:e.target.value}})}/></label></div>
      :<div className="cell-edit"><span>{t('matrix.value')}: <Num v={x.value} cycle={c.config}/></span><span>{t('matrix.asp')}: <Num v={x.asp} cycle={c.config}/></span></div>}
      <div className="mx-vol">{t('matrix.volume')}: <strong><Num v={live(x.id).volume??null} kind="volume" cycle={c.config}/></strong> {x.unit} {isSug?<span className="chip chip-info">{t('mx.fromPrognosis')}</span>:null}</div>
      {live(x.id).error?<small className="chip chip-bad" title={live(x.id).error}>{t('wiz.cellInvalid')}</small>:null}
      {s?<>{ref(t('mx.closed',{y:Y-1}),s.closed,x.unit)}{ref(<>{t('mx.prognosis',{y:Y})} <ProgTag src={c.prognosisSource}/></>,s.prognosis,x.unit)}</>:null}</td>;})}
    <td className="mx-total">{valueTotal(v.byCompany[co])}{v.byCompany[co]?.volume&&!v.byCompany[co].mixedUnits?<small className="sub"> · <Num v={v.byCompany[co].volume} kind="volume" cycle={c.config}/> {v.byCompany[co].unit}</small>:null}</td></tr>)}</tbody>
   <tfoot><tr><th scope="row">{t('mx.channelTotal')}</th>{CHANNELS.map(ch=><td key={ch} className="mx-total">{valueTotal(v.byChannel[ch])}<small className="sub"> · {t('mx.volumeNA')}</small></td>)}
    <td className="mx-total"><strong>{valueTotal(v.group)}</strong><small className="sub"> · {t('mx.volumeNA')}</small></td></tr></tfoot>
  </table></div>
  <p className="sub">{t('mx.totalsNote')}</p>
  {editable?<ConfirmButton label={t('common.save')} confirm={t('matrix.saveConfirm',{year:c.planningYear})} disabled={act.busy} onConfirm={save}/>:null}
 </div></section>;
}
