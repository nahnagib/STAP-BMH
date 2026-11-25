'use client';
// Target allocation (§16): the scopes the actor allocates (or, read-only, the top of what they may see), opened in
// the six-column planning table with drill-down to any visible level.
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Chip,Notice,useAction} from './common.js';
import PlanningTable from './planning-table.js';

export default function AllocationTab({api,data,session}){
 const {t}=useT(),act=useAction(),c=data.cycle;
 const [scopes,setScopes]=useState(null),[node,setNode]=useState(null);
 useEffect(()=>{act.run(async()=>{const s=await api(`cycles/${c.id}/scopes`);setScopes(s);setNode(n=>n||s.find(x=>x.allocates)?.id||s[0]?.id||null);});},[c.id,c.version,session.role]);
 if(!scopes)return <Notice error={act.error}/>;
 return <div className="allocation-layout">
  <nav className="scope-list" aria-label={t('alloc.myScopes')}><h3>{t('alloc.myScopes')}</h3>
   <ul>{scopes.map(s=><li key={s.id}><button className={node===s.id?'active':''} aria-current={node===s.id} onClick={()=>setNode(s.id)}><span>{s.name}</span><small>{t('node.'+s.type)}</small>{s.status?<Chip kind="scope" value={s.status}/>:null}</button></li>)}</ul>
   {!scopes.length?<p className="sub">{t('alloc.noScope')}</p>:null}
  </nav>
  <div className="scope-main">{node?<PlanningTable key={node} api={api} cycleId={c.id} nodeId={node} onOpen={setNode}/>:<p>{t('alloc.noScope')}</p>}</div>
 </div>;
}
