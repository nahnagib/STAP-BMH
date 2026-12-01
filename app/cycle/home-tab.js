'use client';
// UX redesign slice 2 (D-85): Home for directors, managers and team leaders — where the plan stands in one sentence,
// one big button for the next action, what was sent back (comment in full), and who we are still waiting on with
// "Send reminder". Before the target is published: the waiting screen and nothing else. Decisions come from
// lib/ux/flow.mjs (homeFor); the data from GET /cycles/:id/home; the server enforces everything.
import {useEffect,useState} from 'react';
import {Clock,CornerUpLeft,Hourglass,ArrowRight,Bell,CheckCircle2} from 'lucide-react';
import {useT} from '../i18n.js';
import {Notice,useAction} from './common.js';
import {homeFor,daysSince} from '../../lib/ux/flow.mjs';
import {DashboardTab} from './reports-tabs.js';
import '../flow.css';

export function WaitingScreen(){
 const {t}=useT();
 return <section className="home-waiting" role="status">
  <span className="hw-icon" aria-hidden="true"><Hourglass size={32}/></span>
  <h2>{t('home.waiting.title')}</h2><p className="hw-lead">{t('home.s.waiting')}</p><p className="sub">{t('home.waiting.body')}</p>
 </section>;
}
const since=(t,at)=>{const d=daysSince(at);return d===null?'':d===0?t('home.waitingOn.today'):t('home.waitingOn.days',{n:d});};

export default function HomeTab({api,data,session,steps,onGo,onChange}){
 const {t,date}=useT(),act=useAction(),c=data.cycle,[h,setH]=useState(null),[figures,setFigures]=useState(false),[nonce,setNonce]=useState(0);
 useEffect(()=>{act.run(async()=>setH(await api(`cycles/${c.id}/home`)));},[c.id,data,nonce]);
 if(!h)return <Notice error={act.error}/>;
 const chan=id=>data.cells.find(x=>x.channelId===id)?.channel??null;
 const plan=homeFor(session.role,{status:c.status,steps,home:h.mine?{...h,mine:h.mine.map(m=>({...m,channel:chan(m.channelId)}))}:h});
 if(plan.waiting)return <WaitingScreen/>;
 const first=(session.user?.name||'').split(' ')[0];
 const cooling=w=>!!w.lastReminder&&Date.now()-new Date(w.lastReminder).getTime()<h.reminderCooldownHours*3600e3;
 const remind=w=>act.run(async()=>{await api(`cycles/${c.id}/remind`,{method:'POST',data:{node:w.node}});setNonce(n=>n+1);},t('home.remind.done',{name:w.owner||w.name}));
 return <div className="home stack">
  <section className="home-hero">
   <p className="home-hello">{t('home.hello',{name:first})}</p>
   <p className="home-sentence">{t(plan.sentence.key,plan.sentence.params)}</p>
   {plan.primary?<button type="button" className="primary home-go" onClick={()=>onGo(plan.primary.to)}>{t(plan.primary.label)} <ArrowRight size={18} className="flip-rtl" aria-hidden="true"/></button>:null}
  </section>
  <Notice error={act.error} message={act.message}/>
  {h.returned.length?<section className="home-card home-returned" aria-labelledby="home-returned">
   <h2 id="home-returned"><CornerUpLeft size={18} aria-hidden="true"/> {t('home.returned.title')}</h2>
   <ul>{h.returned.map(r=><li key={r.id}>
    <p className="hr-meta">{t('home.returned.by',{who:r.byRole==='System'?t('home.returned.system'):[r.by,r.byRole].filter(Boolean).join(' · '),date:date(r.at)})}{h.mine.length>1?<> · {t('home.returned.on',{name:r.nodeName})}</>:null}</p>
    <blockquote>{r.comment}</blockquote></li>)}</ul>
  </section>:null}
  {h.waiting.length||h.toReview.length||['TARGET_ALLOCATION','ORGANIZATIONAL_REVIEW'].includes(c.status)&&session.role!=='Team Leader'?<section className="home-card" aria-labelledby="home-waiting">
   <h2 id="home-waiting"><Clock size={18} aria-hidden="true"/> {t('home.waitingOn.title')}</h2>
   {h.waiting.length?<ul className="home-people">{h.waiting.map(w=><li key={w.node}>
    <div className="hp-who"><strong>{w.owner||t('home.owner.none')}</strong><span className="sub"> · <bdi>{w.name}</bdi></span>
     <small className={'hp-state'+(w.status==='RETURNED_FOR_REVISION'?' bad':'')}>{t('home.st.'+w.status)} · {t('home.waitingOn.since',{d:since(t,w.since)})}{w.lastReminder?<> · {t('home.waitingOn.reminded',{when:since(t,w.lastReminder)})}</>:null}</small></div>
    {w.canRemind?<button type="button" className="ghost small" disabled={act.busy||cooling(w)} title={cooling(w)?t('home.remind.wait',{h:h.reminderCooldownHours}):undefined} onClick={()=>remind(w)}><Bell size={14} aria-hidden="true"/> {t('home.remind')}</button>
     :<small className="sub">{t('home.waitingOn.noLogin')}</small>}
   </li>)}</ul>:<p className="home-ok"><CheckCircle2 size={16} aria-hidden="true"/> {t('home.waitingOn.none')}</p>}
  </section>:null}
  <div className="home-more"><button type="button" className="ghost small" aria-expanded={figures} onClick={()=>setFigures(x=>!x)}>{t(figures?'home.figuresHide':'home.figures')}</button></div>
  {figures?<DashboardTab api={api} data={data} session={session} onChange={onChange}/>:null}
 </div>;
}
