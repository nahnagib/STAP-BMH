'use client';
// Target allocation (§16; layout D-71): one full-width page per scope. It opens on the first scope the actor
// allocates (else the top of what they may see); the breadcrumb and "Go to…" in the page move between levels.
import {useEffect,useState} from 'react';
import {useT} from '../i18n.js';
import {Notice,useAction} from './common.js';
import PlanningTable from './planning-table.js';
import SplitScreen from './split-screen.js';
import {FIELD_ROLES} from '../../lib/ux/flow.mjs';

export default function AllocationTab(props){
 // D-100: the field roles split on the new screen (one row per direct report, drill-down); the Admin's Data › Advanced
 // keeps the per-scope table
 if(FIELD_ROLES.includes(props.session.role))return <SplitScreen key={props.data.cycle.id+(props.focus?.scope||'')} api={props.api} cycleId={props.data.cycle.id} session={props.session} onGo={props.onGo} onSent={props.onSent} start={props.focus?.scope||null}/>;
 return <ScopeTables {...props}/>;
}
function ScopeTables({api,data,session,onTab,onGo,focus=null}){
 const {t}=useT(),act=useAction(),c=data.cycle;
 const [node,setNode]=useState(null),[none,setNone]=useState(false),[roots,setRoots]=useState([]);
 useEffect(()=>{act.run(async()=>{const s=await api(`cycles/${c.id}/scopes`);const first=s.find(x=>x.allocates)?.id||s[0]?.id||null;setNone(!first);setRoots(s.filter(x=>x.allocates||!s.some(y=>y.allocates)).filter((x,i,a)=>a.findIndex(y=>y.id===x.id)===i));setNode(n=>focus?.scope||n||first);});},[c.id,c.version,session.role]);
 // D-90: "Fix it" on Submit opens the exact scope / company-channel / row
 useEffect(()=>{if(focus?.scope)setNode(focus.scope);},[focus?.n]);
 if(act.error)return <Notice error={act.error}/>;
 if(none)return <p>{t('alloc.noScope')}</p>;
 if(!node)return <p className="sub">{t('common.loading')}</p>;
 const f=focus&&focus.scope===node?focus:null;
 return <PlanningTable key={node+(f?'|'+f.n:'')} api={api} cycleId={c.id} nodeId={node} onOpen={setNode} onTab={onTab} onGo={onGo} roots={roots} role={session.role} focus={f}/>;
}
