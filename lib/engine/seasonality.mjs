// Seasonality engine (§10). Daily-rate indices on calendar days (D-02, D-03). Pure.
// A series is {year: [12 decimals or null]}: null = month not loaded (missing), 0 = loaded with no sales.
import {D,div,sum,add,ONE,mul,fixed} from './decimal.mjs';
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
