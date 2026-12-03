// Monthly distribution engine (§21, D-03, D-11, D-16). Pure.
// Weight(m) = Index(m) × eligible calendar days(m); the annual amount is split in proportion to the weights at the
// precision `dp` with the largest-remainder method, so the months add up EXACTLY to the annual amount and none is
// negative. Leftover minor units go to the largest fractional remainders; ties → larger weight → later month.
import {D,mul,units,fromUnits,sum,round,ONE} from './decimal.mjs';
import {daysInMonth,iso,daysInclusive,maxDate} from './dates.mjs';

// Eligible calendar days per month of `year` from `from` (a target start date) to 31 Dec; months outside the plan's
// period (D-82) have none, so a part-year plan is spread over its own months only.
export function eligibleDays(year,from=null,period=null){
 return Array.from({length:12},(_,i)=>{
  if(period&&(i+1<period.from||i+1>period.to))return 0;
  const s=iso(year,i+1,1),e=iso(year,i+1,daysInMonth(year,i+1)),start=from?maxDate(s,from):s;
  return daysInclusive(start,e);
 });
}
export const weightsFor=(indices,days)=>indices.map((ix,i)=>mul(ix??ONE,D(BigInt(days[i]))));
// D-119: the months of a plan made in volume. Each month's value = that month's volume × the row's ASP at the money
// precision; the rounding residual against the annual value goes to the last month that has a volume, so the months
// add up exactly to the annual value as well. volumes: 12 decimals (already distributed); returns 12 decimals.
export function valuesFromVolumes(volumes,asp,annualValue,dp){
 const values=volumes.map(v=>round(mul(v,asp),dp));
 const last=volumes.reduce((k,v,i)=>v>0n?i:k,-1),residual=round(annualValue,dp)-sum(values);
 if(last>=0)values[last]+=residual;
 return values;
}
// Split `amount` (decimal ≥ 0) by `weights` (decimals ≥ 0) at `dp` places. Returns 12 decimals, or throws when a
// positive amount has no eligible weight (it would vanish — blocks final approval, §21).
export function distribute(amount,weights,dp){
 if(amount===null||amount===undefined)return null;
 if(amount<0n)throw Error('A negative annual amount cannot be distributed.');
 const total=sum(weights);
 const U=units(amount,dp);
 if(U===0n)return weights.map(()=>D('0'));
 if(!total||total<=0n){const e=Error('A positive annual target has no eligible month.');e.code='NO_ELIGIBLE_MONTH';throw e;}
 const share=weights.map((w,i)=>({i,w,floor:(U*w)/total,rem:(U*w)%total}));
 let left=U-share.reduce((a,s)=>a+s.floor,0n);
 const order=[...share].filter(s=>s.w>0n).sort((a,b)=>a.rem!==b.rem?(a.rem>b.rem?-1:1):a.w!==b.w?(a.w>b.w?-1:1):b.i-a.i);
 for(let k=0;left>0n;k=(k+1)%order.length,left--)order[k].floor+=1n;
 return share.map(s=>fromUnits(s.floor,dp));
}
