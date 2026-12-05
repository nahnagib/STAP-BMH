'use client';
import {ProgTag} from './common.js';
// The trend under the Split table (split-redesign D-104; VOLUME_PLAN Part 8, D-129) — shared by Split my target,
// Reviews, the Admin segment view and the executive pages. Toggles: segment (each company-channel, and
// "Consolidated" = value only, volumes are never added across companies), Annual · Monthly, Volume · Value (one
// segment only).
//   Monthly: bars = the actual sales of the closed year by month (Jan–Nov solid; December hatched = projected average
//   of the two previous Decembers), line = the plan by month (rows' targets × their seasonality).
//   Annual: bars = actual Y−3, Y−2 and Y−1 (Jan–Nov solid + December projected stacked on top), then the plan as a
//   marker joined by the line, the growth % vs the year before on top of each; the prognosis as a small dashed marker.
// The table under the chart follows the toggles. Every figure is the server's; nothing is computed here but pixel
// positions and the growth % shown on the chart labels. RTL mirrors the chart (January on the right).
import {useEffect,useRef,useState} from 'react';
import {useT} from '../i18n.js';
import {lydShort} from '../../lib/format.mjs';

const LABEL=96,TOTAL=98,H=290,PAD_T=26,PAD_B=26,MIN=860;
const padB=monthly=>monthly?6:PAD_B;   // no month labels in the chart itself in Monthly (the table under it is the axis)
const n0=x=>x===null||x===undefined||x===''?null:Number(x);
const growth=(a,b)=>a===null||b===null||b===0?null:(a/b-1)*100;   // display label only

export default function MonthlyTrend({trend,history,cells,months,cur,cellName,year,progSrc=null}){
 const {t,num,locale}=useT(),rtl=locale==='ar';
 const multi=cells.length>1,opts=[...cells.map(c=>c.id),...(multi?['ALL']:[])];
 const [sel,setSel]=useState(multi?'ALL':cells[0]?.id),[mode,setMode]=useState('MONTHLY'),[measure,setMeasure]=useState('value');
 const key=opts.includes(sel)?sel:opts[0],consolidated=key==='ALL',m=consolidated?'value':measure;
 const wrap=useRef(null),[w,setW]=useState(0),[hover,setHover]=useState(null);
 useEffect(()=>{const el=wrap.current;if(!el)return;const ro=new ResizeObserver(e=>setW(Math.max(MIN,Math.floor(e[0].contentRect.width)-2)));ro.observe(el);return ()=>ro.disconnect();},[!!trend?.[key]?.months,mode]);
 const tr=trend?.[key],hi=history?.[key];
 const label=id=>id==='ALL'?t('mt.consolidated'):cellName(id);
 const unit=consolidated?null:cells.find(c=>c.id===key)?.unit;
 const whole=v=>v===null||v===undefined?'—':num(Math.round(Number(v)),0),full=v=>v===null||v===undefined?'':num(v,2);
 const short=v=>m==='value'?lydShort(String(v)):num(Math.round(v),0);
 const suffix=m==='value'?cur:(unit||'');
 // ---- the series of the current mode
 const monthly=mode==='MONTHLY';
 const cats=monthly?months.map(x=>({key:x,label:t('month.'+x)})):[...(hi?.years||[]).map(y=>({key:y.year,label:String(y.year)})),{key:'PLAN',label:t('mt.planShort',{y:year})}];
 const actual=monthly?months.map(x=>{const a=hi?.months?.find(y=>y.month===x);return {v:n0(a?.[m]),proj:!!a?.projected};}):null;
 const plan=monthly?months.map(x=>n0(tr?.months?.find(y=>y.month===x)?.[m])):null;
 const years=!monthly?(hi?.years||[]).map(y=>({v:n0(y[m]),ytd:y.ytd?n0(y.ytd[m]):null,dec:y.december?n0(y.december[m]):null})):null;
 const planTotal=n0(tr?.total?.[m]),prog=n0(hi?.prognosis?.[m]);
 const vals=monthly?[...actual.map(x=>x.v),...plan]:[...years.map(y=>y.v),planTotal,prog];
 const max=Math.max(1,...vals.filter(x=>x!==null));
 const n=cats.length,cw=w?(w-LABEL-TOTAL)/n:0;
 const xOf=i=>{const x=LABEL+(i+0.5)*cw;return rtl?w-x:x;};
 const pb=padB(monthly),yOf=v=>PAD_T+(1-v/max)*(H-PAD_T-pb),hOf=v=>Math.max(0,H-pb-yOf(v));
 const ticks=[0,0.25,0.5,0.75,1].map(f=>f*max);
 const linePts=monthly?plan.map((v,i)=>v===null?null:`${xOf(i)},${yOf(v)}`).filter(Boolean):[...(years.length&&years.at(-1).v!==null?[`${xOf(years.length-1)},${yOf(years.at(-1).v)}`]:[]),...(planTotal!==null?[`${xOf(n-1)},${yOf(planTotal)}`]:[])];
 const has=monthly?plan.some(v=>v!==null)||actual.some(x=>x.v!==null):years.some(y=>y.v!==null)||planTotal!==null;
 const bw=cw*0.56,tip=i=>monthly?`${cats[i].label} · ${t('mt.actual',{y:year-1})}: ${full(actual[i].v)} ${suffix}${actual[i].proj?' ('+t('mt.projectedShort')+')':''} · ${t('mt.plan',{y:year})}: ${full(plan[i])} ${suffix}`
  :i<years.length?`${cats[i].label}: ${full(years[i].v)} ${suffix}`:`${t('mt.plan',{y:year})}: ${full(planTotal)} ${suffix} · ${t('mt.prognosis',{y:year})}: ${full(prog)} ${suffix}`;
 return <section className="mtr" aria-live="polite">
  <div className="mtr-head"><h3>{t('sv.trend.title')}</h3>
   {multi?<div className="seg" role="tablist" aria-label={t('mt.segment')}>{opts.map(id=><button key={id} type="button" role="tab" aria-selected={id===key} className={id===key?'active':''} onClick={()=>setSel(id)}>{label(id)}</button>)}</div>:null}
   <div className="seg" role="tablist" aria-label={t('mt.view')}>{['ANNUAL','MONTHLY'].map(x=><button key={x} type="button" role="tab" aria-selected={mode===x} className={mode===x?'active':''} onClick={()=>setMode(x)}>{t('mt.'+x)}</button>)}</div>
   {!consolidated?<div className="seg" role="tablist" aria-label={t('mt.measure')}>{['volume','value'].map(x=><button key={x} type="button" role="tab" aria-selected={measure===x} className={measure===x?'active':''} onClick={()=>setMeasure(x)}>{t('mt.m.'+x)}</button>)}</div>
    :<small className="sub">{t('mt.valueOnly')}</small>}
   <span className="grow"/>
   <span className="mtr-legend">{monthly?<><span className="mtr-key actual" aria-hidden="true"/>{t('mt.actual',{y:year-1})}<span className="mtr-key proj" aria-hidden="true"/>{t('mt.decProjected',{y:year-1,y1:year-3,y2:year-2})}<span className="mtr-key plan-line" aria-hidden="true"/>{t('mt.plan',{y:year})}</>
    :<><span className="mtr-key actual" aria-hidden="true"/>{t('mt.actualYears')}<span className="mtr-key proj" aria-hidden="true"/>{t('mt.decProjectedShort')}<span className="mtr-key plan-line" aria-hidden="true"/>{t('mt.plan',{y:year})}<span className="mtr-key prog" aria-hidden="true"/>{t('mt.prognosis',{y:year})}</>}</span>
  </div>
  {!has?<p className="sub">{t('sv.trend.none')}</p>:<div className="mtr-scroll" ref={wrap}><div className="mtr-body" style={w?{width:w+2}:undefined}>
   {w?<svg className="mtr-chart" width={w} height={H} role="img" aria-label={t(monthly?'mt.aria.monthly':'mt.aria.annual',{cell:label(key)})} onMouseLeave={()=>setHover(null)}>
    <defs><pattern id="mtr-hatch" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)"><rect width="6" height="6" className="mtr-hatch-bg"/><line x1="0" y1="0" x2="0" y2="6" className="mtr-hatch-line"/></pattern></defs>
    {ticks.map((v,i)=><g key={i}><line x1={rtl?TOTAL:LABEL} x2={rtl?w-LABEL:w-TOTAL} y1={yOf(v)} y2={yOf(v)} className="mtr-grid"/>
     <text x={rtl?w-LABEL+8:LABEL-8} y={yOf(v)+4} textAnchor={rtl?'start':'end'} className="mtr-axis">{short(v)}</text></g>)}
    {monthly?actual.map((x,i)=>x.v===null?null:<rect key={i} x={xOf(i)-bw/2} width={bw} y={yOf(x.v)} height={hOf(x.v)} rx="2" className={'mtr-bar'+(x.proj?' proj':'')+(hover===i?' on':'')}/>)
     :years.map((y,i)=>y.v===null?null:y.ytd!==null&&y.dec!==null?<g key={i}><rect x={xOf(i)-bw/2} width={bw} y={yOf(y.ytd)} height={hOf(y.ytd)} rx="2" className={'mtr-bar'+(hover===i?' on':'')}/>
       <rect x={xOf(i)-bw/2} width={bw} y={yOf(y.v)} height={Math.max(0,yOf(y.ytd)-yOf(y.v))} className="mtr-bar proj"/></g>
      :<rect key={i} x={xOf(i)-bw/2} width={bw} y={yOf(y.v)} height={hOf(y.v)} rx="2" className={'mtr-bar'+(hover===i?' on':'')}/>)}
    {linePts.length>1?<polyline points={linePts.join(' ')} className="mtr-plan" fill="none"/>:null}
    {monthly?plan.map((v,i)=>v===null?null:<circle key={i} cx={xOf(i)} cy={yOf(v)} r="3" className="mtr-plan-dot"/>)
     :<>{planTotal!==null?<circle cx={xOf(n-1)} cy={yOf(planTotal)} r="6" className="mtr-plan-dot big"/>:null}
      {prog!==null?<line x1={xOf(n-1)-bw/2} x2={xOf(n-1)+bw/2} y1={yOf(prog)} y2={yOf(prog)} className="mtr-prog"/>:null}
      {cats.map((c,i)=>{const v=i<years.length?years[i].v:planTotal,prev=i===0?null:i<years.length?years[i-1].v:years.at(-1)?.v??null,g=growth(v,prev);
       return g===null||v===null?null:<text key={'g'+i} x={xOf(i)} y={yOf(v)-8} textAnchor="middle" className={'mtr-growth'+(g<0?' neg':'')}>{`${g>0?'+':''}${num(g,1)}%`}</text>;})}</>}
    {/* SPLIT_FIXES Part 8 (D-139): Monthly has ONE month axis — the month table right under the chart, its columns at the bars' x */}
    {monthly?null:cats.map((c,i)=><text key={c.key} x={xOf(i)} y={H-8} textAnchor="middle" className="mtr-axis">{c.label}</text>)}
    {cats.map((c,i)=><rect key={'h'+c.key} x={xOf(i)-cw/2} width={cw} y={0} height={H} fill="transparent" onMouseEnter={()=>setHover(i)} onFocus={()=>setHover(i)} tabIndex={0} aria-label={tip(i)}><title>{tip(i)}</title></rect>)}
   </svg>:<div style={{height:H}}/>}
   {monthly?<table className="mtr-table"><colgroup><col style={{width:LABEL}}/>{months.map(x=><col key={x}/>)}<col style={{width:TOTAL}}/></colgroup>
    <thead><tr><th scope="col" className="mtr-rowh"><span className="sr-only">{t('split.col.month')}</span></th>{months.map((x,i)=><th key={x} scope="col" className={hover===i?'on':undefined}>{t('month.'+x)}</th>)}<th scope="col" className="mtr-total">{t('alloc.total')}</th></tr></thead>
    <tbody>
     <tr><th scope="row" className="mtr-rowh">{t('mt.actual',{y:year-1})}</th>{actual.map((x,i)=><td key={i} className={(hover===i?'on ':'')+(x.proj?'mtr-proj':'')} title={x.proj?t('mt.decProjected',{y:year-1,y1:year-3,y2:year-2}):undefined}>{whole(x.v)}{x.proj?'*':''}</td>)}
      <td className="mtr-total">{whole(actual.every(x=>x.v===null)?null:actual.reduce((a,x)=>a+(x.v||0),0))}</td></tr>
     <tr><th scope="row" className="mtr-rowh">{t('mt.planPct',{y:year})}</th>{months.map((x,i)=>{const p=tr?.months?.find(y=>y.month===x)?.pct;return <td key={x} className={hover===i?'on':undefined}>{p===null||p===undefined?'—':num(p,2)}</td>;})}<td className="mtr-total">{tr?.months?num('100',2):'—'}</td></tr>
     <tr><th scope="row" className="mtr-rowh">{t('mt.plan',{y:year})} ({suffix})</th>{plan.map((v,i)=><td key={i} className={hover===i?'on':undefined} title={full(v)}>{whole(v)}</td>)}<td className="mtr-total" title={full(planTotal)}>{whole(planTotal)}</td></tr>
    </tbody></table>
   :<table className="mtr-table mtr-annual"><thead><tr><th scope="col" className="mtr-rowh"><span className="sr-only">{t('mt.view')}</span></th>{years.map((y,i)=><th key={i} scope="col">{cats[i].label}</th>)}<th scope="col">{t('mt.planShort',{y:year})}</th><th scope="col">{t('mt.growth',{y:year-1})}</th></tr></thead>
    <tbody><tr><th scope="row" className="mtr-rowh">{t('mt.m.'+m)} ({suffix})</th>{years.map((y,i)=><td key={i} title={full(y.v)}>{whole(y.v)}{y.dec!==null?<small className="sub"> ({t('mt.incDec',{v:whole(y.dec)})})</small>:null}</td>)}
     <td title={full(planTotal)}><strong>{whole(planTotal)}</strong></td><td>{(()=>{const g=growth(planTotal,years.at(-1)?.v??null);return g===null?'—':`${g>0?'+':''}${num(g,1)}%`;})()}</td></tr>
     <tr><th scope="row" className="mtr-rowh">{t('mt.prognosis',{y:year})} <ProgTag src={progSrc}/></th>{years.map((y,i)=><td key={i}/>)}<td title={full(prog)}>{whole(prog)}</td><td/></tr></tbody></table>}
  </div></div>}
 </section>;
}
