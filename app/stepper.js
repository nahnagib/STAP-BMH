'use client';
// UX redesign slice 1 (D-84): the work flow as a stepper — See my target → (My team) → Split → Submit → Approved.
// States come from lib/ux/flow.mjs (stepperFor); colour is always paired with an icon and words.
import {Check,Lock,CircleDot,Circle,CornerUpLeft} from 'lucide-react';
import {useT} from './i18n.js';
import './flow.css';

// D-90: an open step (done or current) with a page of its own is a link to it (onGo(menu id)).
const GO={approved:'final',team:'team',split:'split',submit:'submit',ccoTarget:'home',ccoSegments:'approve',ccoApprove:'approve',ccoFinal:'monthly'};   // + REVIEWS_CCO Part 8.1: the CCO's steps
export default function Stepper({steps,onGo}){
 const {t,date}=useT();
 // the reason is written once: on the current step and on the first locked step after it (the others say "Locked")
 const firstLocked=steps.findIndex(s=>s.state==='locked');
 return <ol className="flow-stepper" aria-label={t('step.aria')}>{steps.map((s,i)=>{
  const returned=s.state==='returned';   // D-150: the step with the work after a send back (red, ↩)
  const Icon=s.state==='done'?Check:returned?CornerUpLeft:s.state==='current'?CircleDot:s.state==='open'?Circle:Lock;
  const full=s.reason?t(s.reason,{prev:s.prev?t(s.prev):''}):s.note?t(s.note):null,why=s.state==='locked'&&i!==firstLocked?null:full;
  return <li key={s.key} className={'fs-'+s.state} aria-current={s.state==='current'?'step':undefined} title={full||undefined}>
   <span className="fs-mark" aria-hidden="true"><Icon size={16}/></span>
   {(()=>{const text=<span className="fs-text"><span className="fs-label"><span className="fs-num">{i+1}.</span> {t(s.label)}</span>
    <small className="fs-state">{t('step.state.'+s.state)}</small>{why?<small className="fs-why">{why}</small>:null}
    {returned&&s.returned?<small className="fs-why fs-by">{t('step.returnedBy',{by:s.returned.by||t('home.returned.system'),date:s.returned.at?date(s.returned.at):''})}</small>:null}</span>;
    // D-91: a step is a link exactly when it is not locked (Submit is 'open' while splitting: its checklist says what is left)
    const open=s.state!=='locked'&&(s.key!=='approved'||(s.state==='done'&&!s.note));   // D-151: step 4 links to the Final plan once final
    return onGo&&GO[s.key]&&open?<button type="button" className="fs-go" onClick={()=>onGo(GO[s.key])}>{text}</button>:text;})()}
  </li>;})}</ol>;
}
