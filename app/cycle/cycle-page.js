'use client';
// The planning cycle (docs/specs/target-planning-2027.md): one workspace whose tabs follow the acting role (§23).
// The server enforces the same role and scope on every call; tabs only decide what is shown.
import {useCallback,useEffect,useState} from 'react';
import {useT,LanguageToggle} from '../i18n.js';
import {Chip,Notice,useAction} from './common.js';
import SetupTab,{CreateCycle} from './setup-tab.js';
import MatrixTab from './matrix-tab.js';
import WorkforceTab from './workforce-tab.js';
import AllocationTab from './allocation-tab.js';
import ReviewsTab from './reviews-tab.js';
import './cycle.css';

const STEPS=['ADMIN_SETUP','WORKFORCE_PLANNING','TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW','ADMIN_REVIEW','PENDING_CCO','PENDING_CFO','PENDING_CEO','FINALIZED'];
export const TABS_BY_ROLE={
 Admin:['setup','matrix','workforce','allocation','reviews'],
 Director:['workforce','allocation','reviews'],
 'Sales Manager':['allocation','reviews'],
 'Team Leader':['allocation','reviews'],
 CCO:['reviews','matrix','allocation'],CFO:['reviews','matrix','allocation'],CEO:['reviews','matrix','allocation'],
 Salesperson:[],
};
export default function CyclePage({api,session}){
 const {t}=useT(),act=useAction();
 const [cycles,setCycles]=useState(null),[data,setData]=useState(null),[tab,setTab]=useState(null),[nonce,setNonce]=useState(0);
 const tabs=TABS_BY_ROLE[session.role]||[];
 const load=useCallback(async()=>{
  const list=await api('cycles');setCycles(list);
  if(list.length)setData(await api('cycles/'+list[0].id));else setData(null);
 },[api]);
 useEffect(()=>{act.run(load);},[load,nonce]);
 useEffect(()=>{if(!tab||!tabs.includes(tab))setTab(tabs[0]||null);},[session.role]);
 const refresh=()=>setNonce(n=>n+1);
 if(!cycles)return <div className="cycle"><Notice error={act.error}/>{t('common.loading')}</div>;
 const c=data?.cycle,idx=c?STEPS.indexOf(c.status):-1;
 return <div className="cycle">
  <div className="pagehead"><div><h1>{t('app.cycle')}{c?` ${c.planningYear}`:''}</h1>
   {c?<div className="sub"><Chip kind="status" value={c.status}/> · {t('common.version',{v:c.currentVersion})}</div>:null}</div><LanguageToggle/></div>
  <Notice error={act.error}/>
  {!c?(session.role==='Admin'?<CreateCycle api={api} onDone={refresh}/>:<p>{t('cycle.none')}</p>):<>
   <ol className="stepper" aria-label={t('app.cycle')}>{STEPS.map((s,i)=><li key={s} className={i<idx?'done':i===idx?'current':''}>{t('status.'+s)}</li>)}</ol>
   {tabs.length>1?<div className="tabs" role="tablist">{tabs.map(k=><button key={k} role="tab" aria-selected={tab===k} className={tab===k?'active':''} onClick={()=>setTab(k)}>{t('tab.'+k)}</button>)}</div>:null}
   {tab==='setup'?<SetupTab api={api} data={data} onChange={refresh}/>
   :tab==='matrix'?<MatrixTab api={api} data={data} session={session} onChange={refresh}/>
   :tab==='workforce'?<WorkforceTab api={api} data={data} session={session} onChange={refresh}/>
   :tab==='allocation'?<AllocationTab api={api} data={data} session={session}/>
   :tab==='reviews'?<ReviewsTab api={api} data={data} session={session} onChange={refresh}/>
   :<p>{t('cycle.none')}</p>}
  </>}
 </div>;
}
