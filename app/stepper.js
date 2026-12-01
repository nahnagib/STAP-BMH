'use client';
// UX redesign slice 1 (D-84): the work flow as a stepper — See my target → (My team) → Split → Submit → Approved.
// States come from lib/ux/flow.mjs (stepperFor); colour is always paired with an icon and words.
import {Check,Lock,CircleDot,CornerUpLeft} from 'lucide-react';
import {useT} from './i18n.js';
import './flow.css';

export default function Stepper({steps}){
 const {t}=useT();
 // the reason is written once: on the current step and on the first locked step after it (the others say "Locked")
 const firstLocked=steps.findIndex(s=>s.state==='locked');
 return <ol className="flow-stepper" aria-label={t('step.aria')}>{steps.map((s,i)=>{
  const returned=s.note==='step.note.returned';
  const Icon=s.state==='done'?Check:returned?CornerUpLeft:s.state==='current'?CircleDot:Lock;
  const full=s.reason?t(s.reason,{prev:s.prev?t(s.prev):''}):s.note?t(s.note):null,why=s.state==='locked'&&i!==firstLocked?null:full;
  return <li key={s.key} className={'fs-'+s.state+(returned?' fs-returned':'')} aria-current={s.state==='current'?'step':undefined} title={full||undefined}>
   <span className="fs-mark" aria-hidden="true"><Icon size={16}/></span>
   <span className="fs-text"><span className="fs-label"><span className="fs-num">{i+1}.</span> {t(s.label)}</span>
    <small className="fs-state">{t('step.state.'+s.state)}</small>{why?<small className="fs-why">{why}</small>:null}</span>
  </li>;})}</ol>;
}
