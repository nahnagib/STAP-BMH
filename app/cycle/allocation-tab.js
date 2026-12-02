'use client';
// Target allocation (§16; layout D-71): one full-width page per scope. It opens on the first scope the actor
// allocates (else the top of what they may see); the breadcrumb and "Go to…" in the page move between levels.
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,useAction} from './common.js';
import PlanningTable from './planning-table.js';

export default function AllocationTab({api,data,session,onTab}){
 const {t}=useT(),act=useAction(),c=data.cycle;
 const [node,setNode]=useState(null),[none,setNone]=useState(false),[roots,setRoots]=useState([]);
 useEffect(()=>{act.run(async()=>{const s=await api(`cycles/${c.id}/scopes`);const first=s.find(x=>x.allocates)?.id||s[0]?.id||null;setNone(!first);setRoots(s.filter(x=>x.allocates||!s.some(y=>y.allocates)).filter((x,i,a)=>a.findIndex(y=>y.id===x.id)===i));setNode(n=>n||first);});},[c.id,c.version,session.role]);
 if(act.error)return <Notice error={act.error}/>;
 if(none)return <p>{t('alloc.noScope')}</p>;
 if(!node)return <p className="sub">{t('common.loading')}</p>;
 return <PlanningTable key={node} api={api} cycleId={c.id} nodeId={node} onOpen={setNode} onTab={onTab} roots={roots} role={session.role}/>;
}
