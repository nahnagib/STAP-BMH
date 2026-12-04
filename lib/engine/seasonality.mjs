// Seasonality engine (§10). Daily-rate indices on calendar days (D-02, D-03). Pure.
// A series is {year: [12 decimals or null]}: null = month not loaded (missing), 0 = loaded with no sales.
import {D,div,sum,add,ONE,mul,fixed,round} from './decimal.mjs';
import {daysInMonth} from './dates.mjs';

const days=(y,m)=>D(BigInt(daysInMonth(y,m)));
// December index (§10.1): avg daily sales in December ÷ avg daily sales in September–November, over the reference
// years that have all four months. Returns {index, years, decSales, decDays, baseSales, baseDays} or null.
export function decemberIndex(series,years){
 let decS=D('0'),decD=D('0'),baseS=D('0'),baseD=D('0');const used=[];
 for(const y of years){
  const s=series[y];if(!s||[8,9,10,11].some(i=>s[i]===null||s[i]===undefined))continue;
  used.push(y);decS=add(decS,s[11]);decD=add(decD,days(y,12));
  for(const m of [9,10,11]){baseS=add(baseS,s[m-1]);baseD=add(baseD,days(y,m));}
 }
 if(!used.length)return null;
 const index=div(div(decS,decD),div(baseS,baseD));
 return index===null||index<=0n?null:{index,years:used,decSales:decS,decDays:decD,baseSales:baseS,baseDays:baseD};
}
// Monthly indices (§10.2): month avg daily sales ÷ overall avg daily sales, over the reference years. Every month
// needs at least one reference year with data, and overall sales must be positive; otherwise null (use a fallback).
export function monthlyIndices(series,years){
 const monthS=Array(12).fill(D('0')),monthD=Array(12).fill(D('0')),seen=Array(12).fill(0);const used=new Set();
 for(const y of years){const s=series[y];if(!s)continue;
  for(let i=0;i<12;i++){if(s[i]===null||s[i]===undefined)continue;monthS[i]=add(monthS[i],s[i]);monthD[i]=add(monthD[i],days(y,i+1));seen[i]++;used.add(y);}}
 if(seen.some(n=>n===0))return null;
 const overall=div(sum(monthS),sum(monthD));
 if(overall===null||overall<=0n)return null;
 const indices=monthS.map((s,i)=>div(div(s,monthD[i]),overall));
 if(indices.some(x=>x===null||x<0n))return null;
 return {indices,years:[...used].sort(),monthsCovered:seen};
}
// A profile for one level, or null when the data cannot support one.
export function profileFor(series,years){
 const m=monthlyIndices(series,years);if(!m)return null;
 const dec=decemberIndex(series,years);
 const partial=years.some(y=>!series[y]||series[y].some(v=>v===null||v===undefined));
 return {indices:m.indices,decIndex:dec?.index??null,decDetail:dec,years:m.years,partialReferenceYears:partial};
}
export const NEUTRAL={indices:Array(12).fill(ONE),decIndex:ONE,decDetail:null,years:[],partialReferenceYears:false};
// Fallback chain (§10.3): company-channel → channel → company → group → neutral 1.0. `candidates` is an ordered
// list of {level, series}. The level used is recorded; anything but the cell itself is low confidence.
export function resolveProfile(candidates,years){
 for(const c of candidates){
  const p=profileFor(c.series,years);
  if(p)return {...p,level:c.level,lowConfidence:c.level!=='COMPANY_CHANNEL'||p.partialReferenceYears||p.decIndex===null,
   decIndex:p.decIndex,decIndexFallback:p.decIndex===null};
 }
 return {...NEUTRAL,level:'NEUTRAL',lowConfidence:true,decIndexFallback:true};
}
// The December index to use: the profile's, else neutral 1.0 (flagged by the caller).
export const decIndexOf=p=>p.decIndex??ONE;
// Monthly weights for distribution (D-03): index × eligible calendar days, normalized over eligible months.
export function normalizedWeights(indices,eligibleDays){
 const w=indices.map((ix,i)=>mul(ix,D(BigInt(eligibleDays[i]||0))));
 const total=sum(w);
 return {weights:w,total,normalized:w.map(x=>total&&total>0n?div(x,total):null)};
}
export const toStrings=(list,dp=6)=>list.map(x=>fixed(x,dp));
// Build a 12-month series from rows {year, month, value} for some years; months not loaded are null.
export function seriesFrom(rows,years,loadedThrough){
 const out={};
 for(const y of years){const n=loadedThrough[y]||0;out[y]=n?Array.from({length:12},(_,i)=>i<n?D('0'):null):null;}
 for(const r of rows){const s=out[r.year];if(s&&s[r.month-1]!==null)s[r.month-1]=add(s[r.month-1],typeof r.value==='bigint'?r.value:D(r.value));}
 return out;
}

// SPLIT_CLEANUP Part 3 — Seasonality "Fill for me". Percentages of the plan months, 2 decimals adding to exactly
// 100.00: each share rounded to 2 decimals, the rounding difference on the largest month. 12 strings (0.00 outside
// the plan months). `shares`: one decimal per plan month (any scale: they are normalised to 100 here).
const HUNDRED=D('100');
export function pctsFromShares(shares,months){
 const total=sum(shares);if(total===null||total<=0n)return null;
 const r=shares.map(x=>round(div(mul(x,HUNDRED),total),2));
 let big=0;r.forEach((x,i)=>{if(x>r[big])big=i;});
 r[big]=r[big]+(HUNDRED-sum(r));
 const out=Array(12).fill('0.00');months.forEach((m,i)=>{out[m-1]=fixed(r[i],2);});
 return out;
}
// A row's monthly sales (12 decimals or null = not loaded) → its share per plan month. A month not loaded makes the
// year unusable (null, never a 0 share); a negative month (returns) counts as 0. Null when nothing was sold.
export function salesPcts(values,months){
 if(!values||months.some(m=>values[m-1]===null||values[m-1]===undefined))return null;
 return pctsFromShares(months.map(m=>values[m-1]<0n?0n:values[m-1]),months);
}
// The average of several years' percentages (each already adding to 100), month by month, back to exactly 100.00.
// Years without a usable share (null) are left out; null when none is left.
export function averagePcts(list,months){
 const ok=list.filter(Boolean);if(!ok.length)return null;
 return pctsFromShares(months.map(m=>sum(ok.map(p=>D(p[m-1])))),months);
}
