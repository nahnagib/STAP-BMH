// Monthly patterns and whole-LYD spreading (browser-safe, no database).
// A pattern is 12 shares in basis points (1 bp = 0.01%, 10000 = 100%). Plan amounts are whole LYD; in this module
// they are BigInt whole-LYD units, and `toMilliMonths` turns them back into milli-LYD for the rest of the app.
import {apportion,total,zeros} from './cascade.mjs';
export const BP=10000n,PCT_TOLERANCE=1n;   // the 12 months must add up to 100% ± 0.01%
const big=v=>BigInt(v);

// Even: 8.33% a month, made to add up to 100.00% exactly (8.34% in the first four months).
export const evenBp=()=>apportion(BP,Array(12).fill(1n));
// Shares of a 12-month series (any unit); null when there is nothing to take a pattern from.
export function patternOf(values){const v=values.map(big);if(v.some(x=>x<0n)||total(v)<=0n)return null;return apportion(BP,v);}
// Average of several patterns (e.g. 2025 and 2026 seasonality), still adding up to 100%.
export function averagePattern(patterns){const ok=patterns.filter(Boolean);if(!ok.length)return null;const sum=zeros();for(const p of ok)p.forEach((v,i)=>sum[i]+=big(v));return apportion(BP,sum);}
export const bpTotal=bp=>total(bp.map(big));
export const bpComplete=bp=>{const d=bpTotal(bp)-BP;return (d<0n?-d:d)<=PCT_TOLERANCE;};

// Year spread by 12 weights in whole LYD (a pattern in bp, or 12 equal weights for Even). The rounding remainder
// goes on the largest month (the first one on a tie), so the months add up exactly to the year.
export const EVEN=Object.freeze(Array(12).fill(1n));
export function spreadWhole(year,weights){
 year=big(year);const w=weights.map(big),sum=total(w);if(sum<=0n)return spreadWhole(year,EVEN);
 const months=w.map(x=>year*x/sum);let k=0;w.forEach((x,i)=>{if(x>w[k])k=i;});months[k]+=year-total(months);return months;
}
// % mode: Year × each month's percentage. A pattern that does not add up to 100% is applied as typed (the row
// total then differs from the year and shows red); a complete one goes through spreadWhole.
export function spreadPct(year,bp){const p=bp.map(big);if(bpComplete(p))return spreadWhole(year,p);year=big(year);return p.map(x=>(year*x*2n+BP)/(2n*BP));}
// The pattern of a row in basis points from its whole-LYD months (largest remainder, so it adds up to 100.00%).
export const pctOf=months=>patternOf(months)||Array(12).fill(0n);

// Whole-LYD matrix with exact row and month totals (the suggest split): rows get `weights` of the target, every
// month adds up to the target's month and every row to its annual share. Target months are rounded to whole LYD
// first, keeping their annual total.
export function splitWhole(targetMilli,weights){
 const yearMilli=total(targetMilli.map(big)),year=(yearMilli+500n)/1000n;
 const cols=yearMilli>0n?apportion(year,targetMilli.map(big)):zeros();
 const rows=apportion(year,weights.map(big));
 const out=rows.map(()=>zeros()),frac=[];
 const colLeft=[...cols],rowLeft=[...rows];
 rows.forEach((r,i)=>cols.forEach((c,j)=>{const num=r*c;if(year===0n)return;const v=num/year;out[i][j]=v;colLeft[j]-=v;rowLeft[i]-=v;frac.push({i,j,f:num%year});}));
 frac.sort((a,b)=>a.f===b.f?(a.i-b.i||a.j-b.j):a.f>b.f?-1:1);
 // Hand out the units still missing, largest fraction first, where both the row and the month still need them.
 // Ends: the rows and the months are short by the same total, so while a row is short some month is too.
 while(rowLeft.some(x=>x>0n))for(const {i,j} of frac){if(rowLeft[i]>0n&&colLeft[j]>0n){out[i][j]+=1n;rowLeft[i]--;colLeft[j]--;}}
 return out;
}
// A row's months as whole LYD, keeping its rounded total (for drafts saved with decimals before whole LYD).
export function wholeRow(monthsMilli){const t=total(monthsMilli.map(big));if(t<=0n)return zeros();return apportion((t+500n)/1000n,monthsMilli.map(big));}
export const toMilliMonths=units=>units.map(u=>big(u)*1000n);
export const unitsText=u=>String(big(u));

// Percent text ↔ basis points. "8.33" ↔ 833n. More than two decimals are rounded.
export const formatPct=bp=>{const n=big(bp),a=n<0n?-n:n;return (n<0n?'-':'')+(a/100n)+'.'+String(a%100n).padStart(2,'0');};
export function parsePct(text){const m=/^\s*(\d{1,3})(?:\.(\d*))?\s*%?\s*$/.exec(String(text??''));if(!m)return null;const f=(m[2]||'').padEnd(3,'0');let v=big(m[1])*100n+big(f.slice(0,2));if(Number(f[2])>=5)v+=1n;return v;}

// Seasonality from several years of monthly amounts (null = month not loaded yet, e.g. December 2026). A year with
// missing months is completed from the pattern of the complete years (or, with none, from its own average month)
// before the years are averaged. Null when there is no history.
export function seasonality(years){
 const full=years.filter(y=>y&&y.every(v=>v!==null&&v!==undefined)),fullPats=full.map(patternOf).filter(Boolean),base=averagePattern(fullPats),pats=[...fullPats];
 for(const y of years.filter(y=>y&&!full.includes(y))){
  const known=y.map(v=>v===null||v===undefined?null:big(v)),n=big(known.filter(v=>v!==null).length),ytd=known.reduce((a,v)=>a+(v??0n),0n);
  if(!n||ytd<=0n)continue;
  const share=base?known.reduce((a,v,i)=>v===null?a:a+base[i],0n):n;if(share<=0n)continue;
  pats.push(patternOf(known.map((v,i)=>v!==null?v*share:ytd*(base?base[i]:1n)))); // every month × share keeps it whole
 }
 return averagePattern(pats);
}

// Hook for the Hijri calendar (later): Ramadan and the Eids move about 11 days earlier each year, so a seasonality
// taken from sourceYear should be shifted to fit targetYear. Today it returns the pattern unchanged.
export function hijriShift(bp,{sourceYear,targetYear}={}){void sourceYear;void targetYear;return bp;}
