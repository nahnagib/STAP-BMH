'use client';
// The canonical company × channel matrix (§14). The Admin types each cell's Value and reference ASP (Volume is
// derived by the server); company, channel and group totals are sums of the cells, never typed into the cells.
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,Num,useAction} from './common.js';

export default function MatrixTab({api,data,session,onChange}){
 const {t,company}=useT(),act=useAction(),c=data.cycle;
 const [m,setM]=useState(null),[edit,setEdit]=useState({}),[ind,setInd]=useState({});
 const editable=session.role==='Admin'&&['DRAFT','ADMIN_SETUP'].includes(c.status);
 const load=()=>act.run(async()=>{const r=await api(`cycles/${c.id}/matrix`);setM(r);setEdit(Object.fromEntries(r.cells.map(x=>[x.id,{value:x.value??'',asp:x.asp??''}])));
  setInd({GROUP:r.independent.GROUP??'',...Object.fromEntries(Object.entries(r.independent.COMPANY||{}).map(([k,v])=>['COMPANY:'+k,v])),...Object.fromEntries(Object.entries(r.independent.CHANNEL||{}).map(([k,v])=>['CHANNEL:'+k,v]))});});
 useEffect(()=>{load();},[c.id,c.version]);
 if(!m)return <Notice error={act.error}/>;
 const save=()=>act.run(async()=>{
  const independent={GROUP:ind.GROUP||null,COMPANY:{},CHANNEL:{}};
  for(const [k,v] of Object.entries(ind))if(k.includes(':')&&v!==''){const [kind,key]=k.split(':');independent[kind][key]=v;}
  const r=await api(`cycles/${c.id}/references`,{method:'POST',data:{version:c.version,independent,cells:m.cells.filter(x=>edit[x.id]?.value!=='').map(x=>({cell:x.id,value:edit[x.id].value,asp:edit[x.id].asp||null}))}});
  setM(r);onChange();},t('common.saved'));
 const cell=(co,ch)=>m.cells.find(x=>x.company===co&&x.channel===ch);
 const total=a=><><Num v={a.value} cycle={c.config}/>{a.mixedUnits?<small className="sub"> · {t('matrix.mixedUnits')}</small>:a.volume?<small className="sub"> · <Num v={a.volume} kind="volume" cycle={c.config}/> @ <Num v={a.asp} cycle={c.config}/></small>:null}</>;
 const indInput=key=>editable?<input className="small-input" aria-label={t('matrix.independent')+' '+key} inputMode="decimal" value={ind[key]??''} onChange={e=>setInd({...ind,[key]:e.target.value})}/>:ind[key]?<Num v={ind[key]} cycle={c.config}/>:null;
 return <section className="panel"><div className="panel-head"><h2>{t('tab.matrix')}</h2>{m.ok?<span className="chip chip-good">{t('matrix.reconciled')}</span>:<span className="chip chip-bad">{t('matrix.notReconciled')}</span>}</div>
  <div className="panel-body"><Notice error={act.error} message={act.message}/>
  <div className="table-wrap"><table className="matrix"><thead><tr><th>{t('matrix.company')}</th>{['B2B','B2C'].map(ch=><th key={ch}>{t('channel.'+ch)}</th>)}<th>{t('matrix.total')}</th><th>{t('matrix.independent')}</th></tr></thead>
   <tbody>{Object.keys(m.byCompany).map(co=><tr key={co}><th scope="row">{company(co)}</th>
    {['B2B','B2C'].map(ch=>{const x=cell(co,ch);if(!x)return <td key={ch}>—</td>;
     return <td key={ch}>{editable?<div className="cell-edit"><label>{t('matrix.value')}<input inputMode="decimal" value={edit[x.id]?.value??''} onChange={e=>setEdit({...edit,[x.id]:{...edit[x.id],value:e.target.value}})}/></label>
      <label>{t('matrix.asp')}<input inputMode="decimal" value={edit[x.id]?.asp??''} onChange={e=>setEdit({...edit,[x.id]:{...edit[x.id],asp:e.target.value}})}/></label></div>:<Num v={x.value} cycle={c.config}/>}
      <small className="sub">{t('matrix.volume')}: <Num v={x.volume} kind="volume" cycle={c.config}/> {x.unit}</small></td>;})}
    <td>{total(m.byCompany[co])}</td><td>{indInput('COMPANY:'+co)}</td></tr>)}</tbody>
   <tfoot><tr><th scope="row">{t('matrix.channelTotal')}</th>{['B2B','B2C'].map(ch=><td key={ch}>{m.byChannel[ch]?total(m.byChannel[ch]):'—'}<div>{indInput('CHANNEL:'+ch)}</div></td>)}<td><strong>{total(m.group)}</strong></td><td>{t('group')} {indInput('GROUP')}</td></tr></tfoot>
  </table></div>
  {m.checks.filter(x=>!x.ok).length?<ul className="checks">{m.checks.filter(x=>!x.ok).map((x,i)=><li key={i} className="bad"><code>{x.code}</code> {x.key||''} {x.diff?<>Δ <Num v={x.diff} cycle={c.config}/></>:null}{x.message||''}</li>)}</ul>:null}
  {editable?<button className="primary" disabled={act.busy} onClick={save}>{t('common.save')}</button>:null}
 </div></section>;
}
