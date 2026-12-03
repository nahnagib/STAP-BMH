// Forecasting engine (§11, §12). Pure and deterministic: the same inputs and configuration give the same numbers.
// History: monthly rows per person, plus daily rows where a daily import covers the period (D-15 revised): the
// lookback window then sums real daily sales; outside daily coverage a month's sales are spread evenly over its days.
// A month row may carry `unknown` = value whose volume is unknown (D-51): it counts in Value but not in the ASP basis.
// Every result carries its explanation (§12.4) and warnings; missing data is null (N/A), never 0.
import {D,add,sub,mul,div,sum,root,powInt,ONE,fixed,cmp,absD} from './decimal.mjs';
import {iso,addDays,addMonths,daysInclusive,daysInMonth,monthStart,monthEnd,overlapDays,maxDate,minDate} from './dates.mjs';
import {aspOf} from './calc.mjs';

const N=n=>D(BigInt(n));
const ymKey=(y,m)=>`${y}-${String(m).padStart(2,'0')}`;
const s6=x=>fixed(x,6);
// ---------------------------------------------------------------- plan period (D-82)
// A plan covers months from..to of its planning year (1..12 = the full year). Every figure of a part-year plan is
// the same months: history = those months in past years, Closed / YTD = those months of the closed year, the
// forecast = those months of the planning year. The full year keeps the annual calculation exactly as before.
export const FULL_YEAR=Object.freeze({from:1,to:12});
export const isFullYear=p=>!p||(p.from===1&&p.to===12);
export const inPeriod=(p,m)=>isFullYear(p)||(m>=p.from&&m<=p.to);
export const periodOf=cycle=>({from:Number(String(cycle.forecast_start_date).slice(5,7))||1,to:Number(String(cycle.forecast_end_date).slice(5,7))||12});
// Months of a target start inside the period (a hire who starts in April has 3 months in H1, 6 in H2).
export function monthsInPeriod(targetStart,year,p){
 if(!targetStart)return 0;
 let n=0;for(let m=(p?.from??1);m<=(p?.to??12);m++)if(iso(year,m,1)>=targetStart)n++;
 return n;
}

// ---------------------------------------------------------------- effective months (D-01)
// DATE_BASED_FULL_MONTHS: probation end = joining + probation months − 1 day; target start = 1st of the next
// calendar month; effective months = target start → December of the planning year, inclusive (min 0, max 12).
// SPEC_FORMULA: MAX(0, 12 − joining month − probation months) for a joining date in the planning year.
// probationEndOverride (VOLUME_PLAN Part 5, D-125): an end of probation set by the Admin / director instead of the
// calculated one; the target then starts the month after it (date-based).
export function effectiveMonths(joining,probationMonths,policy,year,period=null,probationEndOverride=null){
 const r=effectiveMonthsYear(joining,probationMonths,policy,year,probationEndOverride);
 if(isFullYear(period))return r;
 const target=r.months?r.targetStart:null,months=r.months?monthsInPeriod(target<iso(year,1,1)?iso(year,1,1):target,year,period):0;
 return {...r,months,period:{from:period.from,to:period.to}};
}
function effectiveMonthsYear(joining,probationMonths,policy,year,override=null){
 const probationEnd=override||addDays(addMonths(joining,probationMonths),-1);
 const [py,pm]=probationEnd.split('-').map(Number),start=pm===12?iso(py+1,1,1):iso(py,pm+1,1);
 const dateBased=()=>{const [sy,sm]=start.split('-').map(Number);if(sy>year)return 0;if(sy<year)return 12;return 12-sm+1;};
 if(policy==='SPEC_FORMULA'&&!override){
  const [jy,jm]=joining.split('-').map(Number);
  if(jy!==year)return {months:dateBased(),probationEnd,targetStart:start,policy,note:'Joining outside the planning year: the date-based rule was used.'};
  const months=Math.max(0,12-jm-probationMonths);
  return {months,probationEnd,targetStart:months?iso(year,12-months+1,1):null,policy};
 }
 return {months:dateBased(),probationEnd,targetStart:start,policy:'DATE_BASED_FULL_MONTHS'};
}
export const strengthScore=(gradeWeight,months)=>gradeWeight===null?null:div(mul(gradeWeight,N(months)),N(12));

// ---------------------------------------------------------------- history helpers
// Sum of a person's months in a year; null when the year is not fully loaded (the "full year" columns). For a
// part-year plan the same months of that year; null when the period's last month is not loaded.
export function periodActual(months,y,loaded,p){
 if(isFullYear(p))return annualActual(months,y,loaded);
 if((loaded[y]||0)<p.to)return {value:null,volume:null,aspBasis:null,reason:'PERIOD_NOT_LOADED'};
 let v=D('0'),q=D('0'),u=D('0'),volMissing=false,rows=0;
 for(let m=p.from;m<=p.to;m++){const r=months.get(ymKey(y,m));if(!r)continue;rows++;v=add(v,r.value);u=add(u,r.unknown??D('0'));if(r.volume===null)volMissing=true;else q=add(q,r.volume);}
 return {value:v,volume:volMissing?null:q,aspBasis:volMissing?null:sub(v,u),rows};
}
export function annualActual(months,y,loaded){
 if((loaded[y]||0)<12)return {value:null,volume:null,aspBasis:null,reason:'YEAR_NOT_LOADED'};
 let v=D('0'),q=D('0'),u=D('0'),volMissing=false,rows=0;
 for(let m=1;m<=12;m++){const r=months.get(ymKey(y,m));if(!r)continue;rows++;v=add(v,r.value);u=add(u,r.unknown??D('0'));if(r.volume===null)volMissing=true;else q=add(q,r.volume);}
 return {value:v,volume:volMissing?null:q,aspBasis:volMissing?null:sub(v,u),rows};
}
// ASP basis of a {value, unknown} total: the value whose volume is known.
const basisOf=(v,u)=>v===null?null:sub(v,u??D('0'));
// Sum of a person's daily rows in [a, b] (inclusive) — only when the daily data covers that whole range.
function dailySum(daily,a,b){
 if(!daily||a<daily.from||b>daily.through)return null;
 let v=D('0'),q=D('0'),u=D('0'),n=0;
 for(let d=a;d<=b;d=addDays(d,1)){const r=daily.days.get(d);if(!r)continue;n++;v=add(v,r.value);if(r.volume===null)u=add(u,r.value);else q=add(q,r.volume);}
 return {value:v,volume:q,unknown:u,rows:n};
}
// Days of month (y,m) the data covers for this person: from max(month start, employment start) to
// min(month end, cutoff). 0 if none.
const covered=(y,m,cutoff,start)=>daysInclusive(maxDate(monthStart(y,m),start||'0000-01-01'),minDate(monthEnd(y,m),cutoff));

// ---------------------------------------------------------------- Closed year (§11)
// Daily average over the lookback window (clipped at the employment start), × December index × remaining days.
export function closedYear(member,ctx){
 const Y1=ctx.year-1,cutoff=ctx.effectiveCutoff,start=member.employmentStart,warnings=[];
 const loadedY1=ctx.loaded[Y1]||0;
 if(!loadedY1)return {ytd:{value:null,volume:null},remaining:{value:null,volume:null},closed:{value:null,volume:null},window:null,warnings:['NO_CURRENT_YEAR_DATA']};
 // YTD: every loaded month of Y1 that starts on or before the cutoff
 let ytdV=D('0'),ytdQ=D('0'),ytdU=D('0'),ytdQMissing=false;
 for(let m=1;m<=loadedY1;m++){if(monthStart(Y1,m)>cutoff)break;const r=member.months.get(ymKey(Y1,m));if(!r)continue;ytdV=add(ytdV,r.value);ytdU=add(ytdU,r.unknown??D('0'));if(r.volume===null)ytdQMissing=true;else ytdQ=add(ytdQ,r.volume);}
 // lookback window
 const L=ctx.config.lookbackDays,wEnd=cutoff,wStartRaw=addDays(cutoff,-(L-1)),wStart=start&&start>wStartRaw?start:wStartRaw;
 const remainingDays=daysInclusive(addDays(cutoff,1),iso(Y1,12,31));
 let window=null,daily={value:null,volume:null,unknown:null};
 if(wStart<=wEnd){
  let wv=D('0'),wq=D('0'),wu=D('0'),wqMissing=false,prorated=false,usedDaily=false;const parts=[];
  for(let y=Number(wStart.slice(0,4));y<=Number(wEnd.slice(0,4));y++)for(let m=1;m<=12;m++){
   const ov=overlapDays(monthStart(y,m),monthEnd(y,m),wStart,wEnd);if(!ov)continue;
   const cov=covered(y,m,cutoff,start);if(!cov)continue;
   const a=maxDate(monthStart(y,m),wStart),b=minDate(monthEnd(y,m),wEnd),ds=dailySum(member.daily,a,b);
   if(ds){   // real daily sales (D-15 revised): no proration
    usedDaily=true;wv=add(wv,ds.value);wq=add(wq,ds.volume);wu=add(wu,ds.unknown);
    parts.push({month:ymKey(y,m),sales:s6(ds.value),daysInWindow:ov,daysCovered:cov,grain:'DAILY',from:a,to:b,salesDays:ds.rows});continue;
   }
   if((ctx.loaded[y]||0)<m){warnings.push('LOOKBACK_MONTH_NOT_LOADED');continue;}
   const r=member.months.get(ymKey(y,m))||{value:D('0'),volume:D('0')};
   const share=div(N(ov),N(cov));if(ov!==cov)prorated=true;
   wv=add(wv,mul(r.value,share));wu=add(wu,mul(r.unknown??D('0'),share));if(r.volume===null)wqMissing=true;else wq=add(wq,mul(r.volume,share));
   parts.push({month:ymKey(y,m),sales:s6(r.value),daysInWindow:ov,daysCovered:cov,grain:'MONTHLY'});
  }
  const days=daysInclusive(wStart,wEnd);
  daily={value:div(wv,N(days)),volume:wqMissing?null:div(wq,N(days)),unknown:div(wu,N(days))};
  window={start:wStart,end:wEnd,days,requestedDays:L,clippedAtEmployment:wStart!==wStartRaw,sales:s6(wv),months:parts,grain:usedDaily?(prorated?'MIXED':'DAILY'):'MONTHLY'};
  if(prorated)warnings.push('MONTHLY_GRAIN_PRORATED');
 }else warnings.push('NO_LOOKBACK_WINDOW');
 const decIndex=ctx.profile.decIndex??ONE;if(ctx.profile.decIndex===null||ctx.profile.decIndex===undefined)warnings.push('DEC_INDEX_NEUTRAL');
 if(remainingDays>0&&cutoff<iso(Y1,12,1))warnings.push('REMAINING_SPANS_MULTIPLE_MONTHS');
 if(ctx.provisional)warnings.push('PROVISIONAL');
 const rem=x=>x===null?null:mul(mul(x,decIndex),N(remainingDays));
 const remaining={value:remainingDays?rem(daily.value):D('0'),volume:remainingDays?rem(daily.volume):D('0'),unknown:remainingDays?rem(daily.unknown):D('0')};
 // The remaining projection per calendar month after the cutoff (the CMGR series needs each month's own share).
 const remainingByMonth={},remainingVolByMonth={},remainingUnkByMonth={};
 if(remainingDays&&daily.value!==null)for(let m=Number(cutoff.slice(5,7));m<=12;m++){
  const from=maxDate(addDays(cutoff,1),monthStart(Y1,m)),n=daysInclusive(from,monthEnd(Y1,m));
  if(n)remainingByMonth[m]=mul(mul(daily.value,decIndex),N(n));
  if(n)remainingVolByMonth[m]=daily.volume===null?null:mul(mul(daily.volume,decIndex),N(n));
  if(n)remainingUnkByMonth[m]=mul(mul(daily.unknown??D('0'),decIndex),N(n));
 }
 const ytd={value:ytdV,volume:ytdQMissing?null:ytdQ,unknown:ytdU,aspBasis:ytdQMissing?null:sub(ytdV,ytdU)};
 const cv=add(ytd.value,remaining.value),cq=add(ytd.volume,remaining.volume),cu=add(ytdU,remaining.unknown??D('0'));
 const closed={value:cv,volume:cq,unknown:cu,aspBasis:cq===null?null:basisOf(cv,cu)};
 const out={ytd,remaining,remainingByMonth,closed,daily,decIndex,remainingDays,window,warnings};
 if(isFullYear(ctx.period))return out;
 // D-82: the same months of the closed year — actual months through the cutoff + the projection of the rest
 const {from,to}=ctx.period;
 let pv=D('0'),pq=D('0'),pu=D('0'),pqMissing=false;
 for(let m=from;m<=Math.min(to,loadedY1);m++){if(monthStart(Y1,m)>cutoff)break;const r=member.months.get(ymKey(Y1,m));if(!r)continue;pv=add(pv,r.value);pu=add(pu,r.unknown??D('0'));if(r.volume===null)pqMissing=true;else pq=add(pq,r.volume);}
 const pytd={value:pv,volume:pqMissing?null:pq,unknown:pu,aspBasis:pqMissing?null:sub(pv,pu)};
 let rv=D('0'),rq=D('0'),ru=D('0'),rqMissing=false;
 for(let m=from;m<=to;m++){if(remainingByMonth[m]===undefined)continue;rv=add(rv,remainingByMonth[m]);ru=add(ru,remainingUnkByMonth[m]??D('0'));if(remainingVolByMonth[m]===null)rqMissing=true;else rq=add(rq,remainingVolByMonth[m]??D('0'));}
 const prem={value:rv,volume:rqMissing?null:rq,unknown:ru};
 const pcv=add(pytd.value,prem.value),pcq=pytd.volume===null||prem.volume===null?null:add(pytd.volume,prem.volume),pcu=add(pu,ru);
 return {...out,ytd:pytd,remaining:prem,closed:{value:pcv,volume:pcq,unknown:pcu,aspBasis:pcq===null?null:basisOf(pcv,pcu)},closedAnnual:closed,period:{from,to}};
}

// ---------------------------------------------------------------- classification (§12, D-24)
export function classify(member,ctx){
 if(member.kind==='PLANNED')return 'C';
 if(!member.employmentStart)return 'B';
 return member.employmentStart<=addMonths(addDays(ctx.effectiveCutoff,1),-12)?'A':'B';
}
const growthChecks=(g,ctx,kind,warnings)=>{
 if(g===null)return g;
 const cfg=ctx.config.growth,limit=D(kind==='annual'?cfg.reviewAnnual:cfg.reviewMonthly);
 let out=g;
 if(cfg.floor!==null&&cfg.floor!==undefined&&cmp(g,D(cfg.floor))<0){out=D(cfg.floor);warnings.push('GROWTH_FLOORED');}
 if(cfg.cap!==null&&cfg.cap!==undefined&&cmp(g,D(cfg.cap))>0){out=D(cfg.cap);warnings.push('GROWTH_CAPPED');}
 if(cmp(absD(g),limit)>0)warnings.push('EXTREME_GROWTH');
 return out;
};

// ---------------------------------------------------------------- Category B method: CMGR (§12.2)
export function cmgrForecast(member,ctx,closed,{fromYm=null}={}){
 const Y1=ctx.year-1,cutoff=ctx.effectiveCutoff,ix=ctx.profile.indices,warnings=[],series=[];
 const start=member.employmentStart;
 let [sy,sm]=(fromYm||(start?start.slice(0,7):`${Y1}-01`)).split('-').map(Number);
 const earliest=Math.min(...Object.keys(ctx.loaded).filter(y=>ctx.loaded[y]>0).map(Number));
 if(sy<earliest){sy=earliest;sm=1;}
 for(let y=sy,m=sm;y<Y1||(y===Y1&&m<=12);m===12?(y++,m=1):m++){
  const key=ymKey(y,m),proj=y===Y1?closed.remainingByMonth?.[m]:undefined,loaded=(ctx.loaded[y]||0)>=m&&monthStart(y,m)<=cutoff;
  const cov=covered(y,m,cutoff,start),dim=daysInMonth(y,m);
  let raw=null,scaled=null,note=null;
  if(proj!==undefined){   // the cutoff's month and every month after it: actual through the cutoff + its share of the projection
   const projDays=daysInclusive(maxDate(addDays(cutoff,1),monthStart(y,m)),monthEnd(y,m));
   raw=add(loaded?(member.months.get(key)?.value??D('0')):D('0'),proj);
   const actualDays=loaded?cov:0,employedFrom=start&&start>monthStart(y,m)?start:monthStart(y,m),employedDays=daysInclusive(employedFrom,monthEnd(y,m));
   scaled=employedDays&&employedDays<dim?mul(raw,div(N(dim),N(employedDays))):raw;
   note=`actual ${actualDays} days + projected ${projDays} days`;
  }else if(loaded&&cov){
   raw=member.months.get(key)?.value??D('0');
   scaled=cov<dim?mul(raw,div(N(dim),N(cov))):raw;if(cov<dim)note=`scaled ${dim}/${cov} days`;
  }
  const index=ix[m-1],des=scaled===null||!index||index<=0n?null:div(scaled,index);
  series.push({month:key,m,y,raw:raw===null?null:s6(raw),normalized:scaled===null?null:s6(scaled),index:s6(index),deseasonalized:des===null?null:s6(des),value:des,note});
 }
 const valid=series.filter(x=>x.value!==null);
 const first=valid[0],last=valid.at(-1);
 const pos=x=>(x.y*12+x.m);
 let cmgr=null,base=last?.value??null,method='CMGR';
 const minMonths=ctx.config.minValidMonthsCmgr;
 if(!last){warnings.push('NO_HISTORY');return {value:null,monthly:null,cmgr:null,base:null,series,method,warnings};}
 if(valid.length<minMonths||first.value<=0n||last.value<=0n||pos(last)===pos(first)){
  warnings.push('CMGR_FALLBACK_FLAT');method='FLAT_BASELINE';cmgr=D('0');
  if(valid.length<minMonths)warnings.push('FEWER_THAN_MIN_MONTHS');if(first.value<=0n)warnings.push('NON_POSITIVE_START');
 }else{
  const intervals=pos(last)-pos(first);
  cmgr=sub(root(div(last.value,first.value),intervals),ONE);
  cmgr=growthChecks(cmgr,ctx,'monthly',warnings);
 }
 if(base<=0n){warnings.push('NON_POSITIVE_BASELINE');base=D('0');}
 const monthly=ix.map((index,i)=>mul(mul(base,powInt(add(ONE,cmgr),i+1)),index));
 return {value:isFullYear(ctx.period)?sum(monthly):sum(monthly.filter((_,i)=>inPeriod(ctx.period,i+1))),monthly,cmgr,base,first:first&&{month:first.month,value:s6(first.value)},last:{month:last.month,value:s6(last.value)},
  intervals:first?pos(last)-pos(first):0,validMonths:valid.length,series,method,warnings};
}

// ---------------------------------------------------------------- Category A: CAGR on Closed (§12.1)
export function cagrForecast(member,ctx,closed){
 const Y1=ctx.year-1,warnings=[],baseYears=[...ctx.config.referenceYears].filter(y=>y<Y1).sort();
 const actual=Object.fromEntries(baseYears.map(y=>[y,annualActual(member.months,y,ctx.loaded)]));
 const valid=baseYears.filter(y=>actual[y].value!==null&&member.employmentStart&&member.employmentStart<=iso(y,1,1));
 if(!valid.length)return null;   // D-05: no complete baseline year
 // the growth rate is measured on full years; a part-year plan applies it to the same months of the closed year (D-82)
 const y=valid[0],base=actual[y].value,n=Y1-y,c=(closed.closedAnnual??closed.closed).value,cp=closed.closed.value;
 if(c===null||cp===null)return {value:null,warnings:['NO_CLOSED'],baseYear:y};
 if(c<=0n){warnings.push('NON_POSITIVE_CLOSED');return {value:D('0'),cagr:null,baseYear:y,base,exponent:n,warnings,method:'CAGR'};}
 if(base<=0n){warnings.push('NON_POSITIVE_BASELINE');return {nonPositiveBase:true,baseYear:y,base,warnings};}
 let g=sub(n===1?div(c,base):root(div(c,base),n),ONE);
 g=growthChecks(g,ctx,'annual',warnings);
 return {value:mul(cp,add(ONE,g)),cagr:g,baseYear:y,base,exponent:n,warnings,method:'CAGR'};
}

// ---------------------------------------------------------------- one existing employee (A or B)
export function forecastExisting(member,ctx){
 const Y1=ctx.year-1,warnings=[...(member.employmentStartInferred?['HIRE_DATE_INFERRED']:[])];
 const closed=closedYear(member,ctx);warnings.push(...closed.warnings);
 const category=classify(member,ctx);
 const actuals=Object.fromEntries([Y1-2,Y1-1].map(y=>[y,periodActual(member.months,y,ctx.loaded,ctx.period)]));
 let res,method;
 if(category==='A'){
  const a=cagrForecast(member,ctx,closed);
  if(a&&!a.nonPositiveBase){res=a;method='CAGR_'+a.baseYear;}
  else{
   if(!a)warnings.push('FALLBACK_CMGR');
   const b=cmgrForecast(member,ctx,closed);
   if(a?.nonPositiveBase&&b.method==='FLAT_BASELINE'){res={value:closed.closed.value,cagr:D('0'),warnings:[...a.warnings]};method='CLOSED_FLAT';}
   else{res={...b,warnings:[...(a?.warnings||[]),...b.warnings]};method=a?'CMGR_NON_POSITIVE_BASE':'FALLBACK_CMGR';}
  }
 }else{
  if(!member.employmentStart)warnings.push('NO_EMPLOYMENT_START');
  res=cmgrForecast(member,ctx,closed);method=res.method;
 }
 warnings.push(...(res.warnings||[]));
 const closedAsp=aspOf(closed.closed.aspBasis??closed.closed.value,closed.closed.volume);   // D-51: value without volume is not in the ASP
 const value=res.value??null,volume=value===null||closedAsp===null?null:div(value,closedAsp);
 if(value!==null&&closedAsp===null)warnings.push('NO_ASP_FOR_VOLUME');
 return {category,method,
  actual:{[Y1-2]:actuals[Y1-2],[Y1-1]:actuals[Y1-1]},ytd:closed.ytd,remaining:closed.remaining,closed:closed.closed,
  forecast:{value,volume,asp:volume===null?null:closedAsp},monthly:res.monthly||null,
  explanation:{category,method,
   employmentStart:member.employmentStart,employmentStartInferred:!!member.employmentStartInferred,
   effectiveCutoff:ctx.effectiveCutoff,provisional:!!ctx.provisional,period:isFullYear(ctx.period)?undefined:{from:ctx.period.from,to:ctx.period.to},
   closedYear:closed.closedAnnual?{value:s6(closed.closedAnnual.value),volume:s6(closed.closedAnnual.volume)}:undefined,
   lookback:closed.window,dailyAverage:{value:s6(closed.daily.value),volume:s6(closed.daily.volume)},
   decIndex:s6(closed.decIndex),remainingDays:closed.remainingDays,
   ytd:{value:s6(closed.ytd.value),volume:s6(closed.ytd.volume)},remaining:{value:s6(closed.remaining.value),volume:s6(closed.remaining.volume)},
   closed:{value:s6(closed.closed.value),volume:s6(closed.closed.volume),asp:s6(closedAsp),valueWithoutVolume:closed.closed.unknown&&closed.closed.unknown!==0n?s6(closed.closed.unknown):undefined},
   cagr:res.cagr!==undefined?s6(res.cagr):undefined,baseYear:res.baseYear,baseline:res.base!==undefined&&res.baseYear?s6(res.base):undefined,exponent:res.exponent,
   cmgr:res.cmgr!==undefined&&!res.baseYear?s6(res.cmgr):undefined,cmgrSeries:res.series?.map(({value,...x})=>x),cmgrFirst:res.first,cmgrLast:res.last,cmgrIntervals:res.intervals,
   monthly:res.monthly?res.monthly.map(s6):undefined,
   seasonality:{level:ctx.profile.level,lowConfidence:!!ctx.profile.lowConfidence,years:ctx.profile.years,indices:ctx.profile.indices.map(s6)},
   configVersion:ctx.configVersion},
  warnings:[...new Set(warnings)]};
}

// ---------------------------------------------------------------- Category C: planned hires (§12.3, D-04)
// hires: [{id, gradeWeight (decimal|null), joining}] in ONE company-channel cell.
// remaining = cell reference target − Σ Category A − Σ Category B.
export function newHireForecasts(hires,{remaining,year,probationMonths,policy,period=null}){
 const rows=hires.map(h=>{const em=effectiveMonths(h.joining,h.probationMonths??probationMonths,policy,year,period);return {...h,effective:em,score:strengthScore(h.gradeWeight,em.months)};});
 const scores=rows.map(r=>r.score);
 const total=sum(scores,{skipMissing:true})??D('0');
 const cell={remaining,totalScore:total,surplus:null,unresolvedGap:null,flags:[]};
 if(remaining===null)cell.flags.push('NO_REFERENCE_TARGET');
 else if(remaining<=0n){cell.flags.push('SURPLUS');cell.surplus=sub(D('0'),remaining);}
 else if(total===0n){cell.flags.push('UNRESOLVED_GAP');cell.unresolvedGap=remaining;}
 const out=rows.map(r=>{
  const w=[];if(r.score===null)w.push('NO_GRADE_WEIGHT');if(r.effective.months===0)w.push('ZERO_EFFECTIVE_MONTHS');
  let value;
  if(remaining===null||r.score===null)value=null;
  else if(remaining<=0n||total===0n||r.score===0n)value=D('0');
  else value=div(mul(remaining,r.score),total);
  if(cell.flags.includes('SURPLUS'))w.push('SURPLUS');
  return {id:r.id,value,effectiveMonths:r.effective.months,probationEnd:r.effective.probationEnd,targetStart:r.effective.targetStart,policy:r.effective.policy,score:r.score,warnings:w};
 });
 return {cell,hires:out};
}
