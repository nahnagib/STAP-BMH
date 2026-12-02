'use client';
// "How the monthly target will look" (split-redesign Part 1.4, D-104) — shared by Split my target and Reviews.
// A full-width chart (Value by month: bars = the plan, dashed line = last year's actual by month) and, directly
// under it, a full-width table with the months as columns (rows %, Volume, Value; Total in bold), each month column
// under its bar. A toggle chooses the company-channel or "Both". The figures are the server's trend (Σ rows × each
// row's seasonality, monthly-distribution engine); nothing is computed here but pixel positions. RTL mirrors the
// chart so January sits on the right, like the table.
import {useEffect,useRef,useState} from 'react';
import {useT} from '../i18n.js';
import {lydShort} from '../../lib/format.mjs';

const LABEL=86,TOTAL=98,H=290,PAD_T=16,PAD_B=26,MIN=980;   // px: label column, Total column, chart height and paddings
const n0=x=>x===null||x===undefined||x===''?null:Number(x);

export default function MonthlyTrend({trend,lastYear,cells,months,cur,cellName,year}){
 const {t,num,locale}=useT(),rtl=locale==='ar';
 const multi=cells.length>1,opts=[...cells.map(c=>c.id),...(multi?['ALL']:[])];
 const [sel,setSel]=useState(multi?'ALL':cells[0]?.id);
 const key=opts.includes(sel)?sel:opts[0];
 const wrap=useRef(null),[w,setW]=useState(0),[hover,setHover]=useState(null);
 // the width comes from the scroll box (its parent decides it), never from the chart itself: the chart cannot hold
 // the page wide; below MIN it scrolls with the first column frozen
 useEffect(()=>{const el=wrap.current;if(!el)return;const ro=new ResizeObserver(e=>setW(Math.max(MIN,Math.floor(e[0].contentRect.width)-2)));ro.observe(el);return ()=>ro.disconnect();},[!!trend?.[key]?.months]);
 const tr=trend?.[key],ly=lastYear?.[key];
 const label=id=>id==='ALL'?t('mt.both'):cellName(id);
 const unit=key==='ALL'?(new Set(cells.map(c=>c.unit)).size===1?cells[0].unit:null):cells.find(c=>c.id===key)?.unit;
 const whole=v=>v===null||v===undefined?'—':num(Math.round(Number(v)),0);
 const full=(v,dp=2)=>v===null||v===undefined?'':num(v,dp);
 const ms=months,n=ms.length,mw=w?(w-LABEL-TOTAL)/n:0;
 const xOf=i=>{const x=LABEL+(i+0.5)*mw;return rtl?w-x:x;};
 const plan=ms.map(m=>n0(tr?.months?.find(x=>x.month===m)?.value));
 const last=ms.map(m=>n0(ly?.months?.find(x=>x.month===m)?.value));
 const max=Math.max(1,...plan.filter(x=>x!==null),...last.filter(x=>x!==null));
 const yOf=v=>PAD_T+(1-v/max)*(H-PAD_T-PAD_B);
 const ticks=[0,0.25,0.5,0.75,1].map(f=>f*max);
 // the dashed line breaks where a month is not loaded
 const segs=[];let curSeg=[];last.forEach((v,i)=>{if(v===null){if(curSeg.length)segs.push(curSeg);curSeg=[];}else curSeg.push(`${xOf(i)},${yOf(v)}`);});if(curSeg.length)segs.push(curSeg);
 const hasLast=last.some(v=>v!==null);
 const at=i=>tr?.months?.find(x=>x.month===ms[i]);
 return <section className="mtr" aria-live="polite">
  <div className="mtr-head"><h3>{t('sv.trend.title')}</h3>
   {multi?<div className="seg" role="tablist" aria-label={t('sv.trend.title')}>{opts.map(id=><button key={id} type="button" role="tab" aria-selected={id===key} className={id===key?'active':''} onClick={()=>setSel(id)}>{label(id)}</button>)}</div>:null}
   <span className="grow"/>
   <span className="mtr-legend"><span className="mtr-key plan" aria-hidden="true"/>{t('mt.plan',{y:year})}{hasLast?<><span className="mtr-key last" aria-hidden="true"/>{t('mt.last',{y:ly.year})}</>:<small className="sub"> · {t('mt.noLast',{y:year-1})}</small>}</span>
  </div>
  {!tr?.months?<p className="sub">{t('sv.trend.none')}</p>:<div className="mtr-scroll" ref={wrap}><div className="mtr-body" style={w?{width:w+2}:undefined}>
   {w?<svg className="mtr-chart" width={w} height={H} role="img" aria-label={t('sv.trend.chart',{cell:label(key)})} onMouseLeave={()=>setHover(null)}>
    {ticks.map((v,i)=><g key={i}><line x1={rtl?TOTAL:LABEL} x2={rtl?w-LABEL:w-TOTAL} y1={yOf(v)} y2={yOf(v)} className="mtr-grid"/>
     <text x={rtl?w-LABEL+8:LABEL-8} y={yOf(v)+4} textAnchor={rtl?'start':'end'} className="mtr-axis">{lydShort(String(v))}</text></g>)}
    {plan.map((v,i)=>v===null?null:<rect key={i} x={xOf(i)-mw*0.28} width={mw*0.56} y={yOf(v)} height={Math.max(0,H-PAD_B-yOf(v))} rx="2" className={'mtr-bar'+(hover===i?' on':'')}/>)}
    {segs.map((s,i)=><polyline key={i} points={s.join(' ')} className="mtr-last" fill="none"/>)}
    {last.map((v,i)=>v===null?null:<circle key={i} cx={xOf(i)} cy={yOf(v)} r="2.5" className="mtr-last-dot"/>)}
    {ms.map((m,i)=><text key={m} x={xOf(i)} y={H-8} textAnchor="middle" className="mtr-axis">{t('month.'+m)}</text>)}
    {ms.map((m,i)=><rect key={'h'+m} x={xOf(i)-mw/2} width={mw} y={0} height={H} fill="transparent" onMouseEnter={()=>setHover(i)} onFocus={()=>setHover(i)} tabIndex={0}
     aria-label={`${t('month.'+m)}: ${full(plan[i])} ${cur}`}><title>{`${t('month.'+m)} · ${t('mt.plan',{y:year})}: ${full(plan[i])} ${cur}${last[i]!==null?` · ${t('mt.last',{y:ly.year})}: ${full(last[i])} ${cur}`:''}`}</title></rect>)}
   </svg>:<div style={{height:H}}/>}
   {hover!==null&&w?<div className="mtr-tip" style={{[rtl?'right':'left']:Math.min(Math.max(LABEL+(hover+0.5)*mw-90,0),w-180)+'px'}} role="tooltip">
    <strong>{t('month.'+ms[hover])}</strong><span>{t('mt.plan',{y:year})}: {full(plan[hover])} {cur}</span>
    {last[hover]!==null?<span>{t('mt.last',{y:ly.year})}: {full(last[hover])} {cur}</span>:null}<span>{full(at(hover)?.pct)} %</span></div>:null}
   <table className="mtr-table"><colgroup><col style={{width:LABEL}}/>{ms.map(m=><col key={m}/>)}<col style={{width:TOTAL}}/></colgroup>
    <thead><tr><th scope="col" className="mtr-rowh"><span className="sr-only">{t('split.col.month')}</span></th>{ms.map((m,i)=><th key={m} scope="col" className={hover===i?'on':undefined}>{t('month.'+m)}</th>)}<th scope="col" className="mtr-total">{t('alloc.total')}</th></tr></thead>
    <tbody>
     <tr><th scope="row" className="mtr-rowh">%</th>{ms.map((m,i)=><td key={m} className={hover===i?'on':undefined}>{at(i)?.pct===null||at(i)?.pct===undefined?'—':num(at(i).pct,2)}</td>)}<td className="mtr-total">{num('100',2)}</td></tr>
     <tr><th scope="row" className="mtr-rowh">{t('split.col.volume')}{unit?` (${unit})`:''}</th>{ms.map((m,i)=><td key={m} title={full(at(i)?.volume)} className={hover===i?'on':undefined}>{whole(at(i)?.volume)}</td>)}<td className="mtr-total" title={full(tr.total.volume)}>{whole(tr.total.volume)}</td></tr>
     <tr><th scope="row" className="mtr-rowh">{t('split.col.value')} ({cur})</th>{ms.map((m,i)=><td key={m} title={full(at(i)?.value)} className={hover===i?'on':undefined}>{whole(at(i)?.value)}</td>)}<td className="mtr-total" title={full(tr.total.value)}>{whole(tr.total.value)}</td></tr>
    </tbody></table>
  </div></div>}
 </section>;
}
